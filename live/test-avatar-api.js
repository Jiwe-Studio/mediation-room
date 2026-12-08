const api=require("./api/avatar.js");
let ok=0,bad=0; const t=(n,c)=>{c?ok++:(bad++,console.log("FAIL",n))};
const {checkAnswer,extractJsonObject}=api;
t("match ok",checkAnswer({type:"match",id:"q3",source:"qa",label:"pattern",answer:"x",cites:["T01","bad"]}).cites.join()==="T01");
t("match no answer",checkAnswer({type:"match",label:"pattern",answer:""})===null);
t("bad label",checkAnswer({type:"match",label:"synthetic",answer:"x"})===null);
t("bad type",checkAnswer({type:"care",answer:"x"})===null);
t("refusal",checkAnswer({type:"refusal",answer:"no",rationale:"why"}).rationale==="why");
t("unknown",checkAnswer({type:"unknown",suggestions:[{id:"q1",text:"a"},{}]}).suggestions.length===1);
t("leaked tokens",extractJsonObject('<|start|>assistant{"type":"unknown"}').type==="unknown");
function res(){return{c:0,b:null,h:{},status(c){this.c=c;return this},json(b){this.b=b;return this},setHeader(k,v){this.h[k]=v}}}
(async()=>{
  delete process.env.OPENROUTER_API_KEY; let r=res(); await api({method:"POST",body:{question:"hi"}},r); t("no key -> unavailable",r.c===503&&r.b.error==="unavailable");
  process.env.OPENROUTER_API_KEY="k";
  global.fetch=async()=>{throw new Error("ENOTFOUND")}; r=res(); await api({method:"POST",body:{question:"hi"}},r); t("unreachable",r.c===503&&r.b.error==="unavailable");
  global.fetch=async()=>({ok:false,status:402,text:async()=>"no credits"}); r=res(); await api({method:"POST",body:{question:"hi"}},r); t("402 budget",r.c===503&&!JSON.stringify(r.b).includes("credits"));
  global.fetch=async()=>({ok:true,json:async()=>({choices:[{message:{content:"Here is some made up story"}}]})}); r=res(); await api({method:"POST",body:{question:"hi"}},r); t("prose -> unavailable, not echoed",r.c===503&&!JSON.stringify(r.b).includes("story"));
  let sent; global.fetch=async(u,o)=>{sent=JSON.parse(o.body);return{ok:true,json:async()=>({choices:[{message:{content:'{"type":"match","id":"T08","source":"excerpt","label":"testimony","answer":"A"}'}}]})}}; r=res(); await api({method:"POST",body:{question:"hi"}},r); t("preset voice-3",sent.model==="@preset/mediation-room-voice-3"&&r.c===200&&r.b.id==="T08");
  r=res(); await api({method:"POST",body:{question:"x".repeat(501)}},r); t("too long",r.c===400);
  console.log(`${ok} passed, ${bad} failed`);
})();
