#!/usr/bin/env bash
# Release gate: use a dedicated temporary bridge, never an existing database.
set -euo pipefail
umask 077
image="${1:?usage: smoke-image.sh image}"
prefix="authsys-smoke-$(openssl rand -hex 6)"
tmp="$(mktemp -d)"
net="$prefix"
pg="$prefix-pg"
redis="$prefix-redis"
app="$prefix-app"
port="${SMOKE_PORT:-13100}"
origin="http://127.0.0.1:$port"
db_password="$(openssl rand -hex 24)"
cleanup() {
  docker rm -fv "$app" "$redis" "$pg" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

docker network create "$net" >/dev/null
docker run -d --name "$pg" --network "$net" --network-alias postgres \
  -e POSTGRES_USER=authsys -e POSTGRES_DB=authsys -e POSTGRES_PASSWORD="$db_password" postgres:18.7-alpine >/dev/null
docker run -d --name "$redis" --network "$net" --network-alias redis redis:7.4.8-alpine >/dev/null
for i in $(seq 1 60); do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U authsys -d authsys >/dev/null 2>&1 && docker exec "$redis" redis-cli ping | grep -qx PONG; then break; fi
  [[ "$i" -lt 60 ]] || { echo "Smoke dependencies did not start"; exit 1; }
  sleep 1
done

cat > "$tmp/env" <<EOF
DATABASE_URL=postgresql://authsys:$db_password@postgres:5432/authsys
REDIS_URL=redis://redis:6379/0
SNOWFLAKE_WORKER_ID=0
OIDC_ISSUER=$origin/oidc
ADMIN_WEB_URL=$origin
OIDC_TRUST_PROXY=
EOF
docker run --rm --entrypoint node "$image" --input-type=module -e '
  import {randomBytes,generateKeyPairSync} from "node:crypto";
  for(const name of ["PERSON_UNIQUE_KEY","PERSON_DATA_KEY","OIDC_STORAGE_KEY","OIDC_COOKIE_KEY"])console.log(name+"="+randomBytes(32).toString("hex"));
  const {privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
  console.log("OIDC_SIGNING_JWK="+Buffer.from(JSON.stringify({...privateKey.export({format:"jwk"}),use:"sig",alg:"RS256",kid:randomBytes(12).toString("hex")})).toString("base64url"));
' >> "$tmp/env"
docker run -d --name "$app" --network "$net" --env-file "$tmp/env" \
  -p "127.0.0.1:$port:3100" "$image" >/dev/null

wait_status(){
  local expected="$1"
  for i in $(seq 1 60); do
    if curl -fsS --max-time 3 "$origin/api/setup-status" 2>/dev/null | grep -q "\"required\":$expected"; then return 0; fi
    sleep 1
  done
  echo "Expected setup status $expected was not reached"
  return 1
}
wait_status true
curl -fsS "$origin/api/health" | grep -q '"status":"setup_required"'
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")" == 0 ]]
# Do not print the ephemeral setup credential, even on failure.
setup="$(docker logs "$app" 2>&1 | grep -oE 'http://127\.0\.0\.1:[0-9]+/setup/[0-9a-f]{64}' | tail -1)"
[[ -n "$setup" ]]
password="$(openssl rand -hex 24)"
# The setup endpoint must reject a legacy non-email identifier without
# initializing the database or consuming the one-time setup link.
invalid_code="$(curl -sS --max-time 30 -o "$tmp/invalid-result" -w '%{http_code}' -H "Origin: $origin" \
  --data-urlencode 'rootName=Smoke group' --data-urlencode 'username=smokefixture' \
  --data-urlencode "password=$password" --data-urlencode "confirm=$password" "$setup")"
[[ "$invalid_code" == 200 ]] || { echo "Expected invalid email to redisplay setup; HTTP $invalid_code"; exit 1; }
grep -q 'role="alert"' "$tmp/invalid-result" || { echo "Invalid email was not reported by setup"; exit 1; }
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")" == 0 ]]
code="$(curl -sS --max-time 180 -o "$tmp/result" -w '%{http_code}' -H "Origin: $origin" \
  --data-urlencode 'rootName=Smoke group' --data-urlencode 'username=SmokeFixture@example.test' \
  --data-urlencode "password=$password" --data-urlencode "confirm=$password" "$setup")"
[[ "$code" == 303 ]] || { echo "Container setup POST returned HTTP $code"; exit 1; }
wait_status false
curl -fsS "$origin/api/health" | grep -q '"status":"ok"'
curl -fsS "$origin/oidc/.well-known/openid-configuration" | grep -q '"issuer":"http://127.0.0.1:'
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM public.administrator WHERE kind='super'")" == 1 ]]
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM public.person WHERE username='smokefixture@example.test'")" == 1 ]]
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM public.person_field WHERE code='email' AND unique_enabled AND enabled")" == 1 ]]
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM public.person_unique_value v JOIN public.person_field f ON f.id=v.field_id JOIN public.person a ON a.id=v.person_id WHERE f.code='email' AND a.username='smokefixture@example.test'")" == 1 ]]
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename='account'")" == 0 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$setup")" == 404 ]]
docker restart "$app" >/dev/null
wait_status false
[[ "$(docker exec "$pg" psql -X -At -U authsys -d authsys -c "SELECT count(*) FROM public.administrator WHERE kind='super'")" == 1 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$setup")" == 404 ]]
echo "PASS: non-root packaged image, bridge-network dependencies, blank database email setup, invalid identifier rejection, canonical email and unique index, restart"
