import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {readingProvider} from './reading894.mjs'
export async function openLocalSDK(folder){
 const pins=JSON.parse(readFileSync(new URL('./sdk.sha.json',import.meta.url),'utf8'))
 for(const [name,hash] of Object.entries(pins)){
  if(createHash('sha256').update(readFileSync(join(folder,name))).digest('hex')!==hash)throw Error('SDK mismatch')
 }
 const {createChatGPT}=await import(pathToFileURL(resolve(folder,'index.js')).href)
 return {createChatGPT,readingProvider}
}
