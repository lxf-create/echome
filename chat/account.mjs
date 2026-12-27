import {account,clientForHost} from './plan.mjs'
try{
 const state=await account(await clientForHost(),process.argv[2])
 console.log(state)
 if(!['plan_authorized','disconnected'].includes(state))process.exitCode=2
}catch{console.error('无法完成操作。请检查原版 SDK、Windows 用户加密、浏览器授权及网络。未切换至其他服务。');process.exitCode=1}
