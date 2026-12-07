import {createContext} from 'react'
export const FieldLabelContext=createContext<{labelId:string;controlId:string;descriptionId?:string}|undefined>(undefined)
