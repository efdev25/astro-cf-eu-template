type L="info"|"warn"|"error";
export function log(l:L,e:string,d?:Record<string,unknown>):void{console[l](JSON.stringify({level:l,event:e,ts:new Date().toISOString(),...d}))}
