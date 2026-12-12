import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const byAttr = (node,key) => node.attrs?.find(attr=>attr.name===key)?.value;
const all = (root,predicate) => (root?.childNodes ?? []).flatMap(node => [...(predicate(node) ? [node] : []),...all(node,predicate)]);
const one = (nodes,label) => { assert.equal(nodes.length,1,label); return nodes[0]; };
const inputs = (root,name) => all(root,node=>node.tagName==="input"&&byAttr(node,"name")===name);
const htmlText = node => node.value ?? (node.childNodes ?? []).map(htmlText).join(" ");
const exact = (url,props) => {
  const fields = new URLSearchParams(url.search);
  const platform=fields.get("platform");
  if (platform) for (const [key,value] of new URLSearchParams(platform.split("?")[1])) {
    assert.equal(fields.has(key),false);
    fields.set(key,value);
  }
  assert.equal(new Set(fields.keys()).size, fields.size);
  fields.delete("platform");
  fields.delete("app");
  assert.deepEqual(Object.fromEntries(fields),props);
};

export async function nativeUnarchiveProbe({ origin, founder, state }) {
  const { parse } = await import(pathToFileURL(process.env.TSDM_NATIVE_STOCK_PARSE5).href);
  state("seed-exact-native-unarchive");
  const initial=state("observe-exact-native-unarchive");
  const collision=process.env.TSDM_NATIVE_ACP_RESEARCH_UNARCHIVE === "profile-collision";
  const log=[];
  async function visit(raw, fields, label, expectedStatus = 200) {
    const url=new URL(raw,origin+"/admin.php");
    assert.equal(url.origin,origin);
    assert.equal(url.pathname,"/admin.php");
    assert.doesNotMatch(decodeURIComponent(url.href),/tsdmapp|tsdmform|tsdmv|nodoc/i);
    const response=await founder.request(url.href,fields?{method:"POST",body:fields.toString()}:{});
    log.push({label,method:fields?"POST":"GET", query:url.search,status:response.status});
    assert.equal(response.status,expectedStatus,JSON.stringify(log));
    return {doc:parse(response.body),body:response.body};
  }
  const search=await visit("/admin.php?action=members&operation=search",null,"discover member search");
  const control=one(all(search.doc,node=>node.tagName==="form"&&inputs(node,"uid").length===1),"exact member search offer");
  assert.deepEqual(all(control,node=>node.tagName==="select"&&byAttr(node,"name")==="tablename").flatMap(select=>all(select,node=>node.tagName==="option").map(option=>byAttr(option,"value"))),["master","archive"]);
  const searchAction=new URL(byAttr(control,"action"),origin+"/admin.php");
  exact(searchAction,{action:"members",operation:"search"});
  async function lookup(slot, count) {
    const url=new URL(searchAction);
    url.searchParams.set("submit","yes"); url.searchParams.set("uid","2"); url.searchParams.set("tablename",slot);
    const page=await visit(url,null,`read exact UID from ${slot}`);
    const words=htmlText(page.doc).replace(/\s+/g," ");
    assert.match(words,new RegExp(`A total of ${count} eligible users were found`));
    assert.deepEqual(inputs(page.doc,"uidarray[]").map(node=>byAttr(node,"value")),count?["2"]:[]);
    return page;
  }
  await lookup("master", 0);
  const archive = await lookup("archive", 1);
  const offered=one(inputs(archive.doc,"unarchivesubmit"),"unarchive button");
  const command=/^document\.cpform\.action='([^']+)';document\.cpform\.submit\(\);$/.exec(byAttr(offered,"onclick"));
  assert.ok(command,"stock unarchive destination is offered");
  const destination=new URL(command[1],origin+"/admin.php");
  exact(destination,{action:"members",operation:"unarchive",uid:"2",tablename:"archive"});
  const resultForm=one(all(archive.doc,node=>node.tagName==="form"&&inputs(node,"uidarray[]").length===1),"archive results form");
  assert.equal(byAttr(inputs(resultForm,"uidarray[]")[0],"disabled"),undefined);
  const hash=(form)=>byAttr(one(inputs(form,"formhash"),"form hash"),"value");
  const confirm=await visit(destination,new URLSearchParams({formhash:hash(resultForm),"uidarray[]":"2",unarchivesubmit:byAttr(offered,"value")}),"request exact unarchive confirmation");
  assert.deepEqual(state("observe-exact-native-unarchive"),initial);
  assert.match(htmlText(confirm.doc).replace(/\s+/g," "),/Are you sure you want to remove 1 users from the archive table\?/);
  const confirmForm=one(all(confirm.doc,node=>node.tagName==="form"&&inputs(node,"confirmed").length===1),"native confirmation");
  assert.deepEqual(inputs(confirmForm,"uidarray[]").map(node=>byAttr(node,"value")),["2"]);
  const finalURL=new URL(byAttr(confirmForm,"action"),origin+"/admin.php");
  exact(finalURL,{action:"members",operation:"unarchive",submit:"yes",confirmed:"yes"});
  if (collision) state("seed-native-unarchive-profile-collision");
  const beforeSubmit=state("observe-exact-native-unarchive");
  const final=await visit(finalURL,new URLSearchParams({formhash:hash(confirmForm),"uidarray[]":"2",confirmed:byAttr(one(inputs(confirmForm,"confirmed"),"confirmation submit"),"value")}),"approve and submit exactly one disposable UID",collision?503:200);
  if (collision) {
    assert.match(final.body,/database error|SQL error/i);
    const after=state("observe-exact-native-unarchive");
    const movedOnly = new Set(["common_member","common_member_count","common_member_status"]);
    for (const [key,rows] of Object.entries(beforeSubmit)){
      assert.deepEqual(after[key].archive,rows.archive,`preserved archive ${key}`);
      assert.deepEqual(after[key].master,movedOnly.has(key) ? [...rows.master,...rows.archive].sort((a,b)=>a.uid-b.uid) : rows.master,`partial master ${key}`);
    }
    return { requests:log,before:beforeSubmit,after,profileCollision:true };
  }
  assert.match(htmlText(final.doc).replace(/\s+/g," "),/1 eligible users were successfully removed from the archive table/);
  await lookup("archive", 0);
  await lookup("master", 1);
  const after=state("observe-exact-native-unarchive");
  for (const [key,rows] of Object.entries(initial)) {
    assert.deepEqual(after[key].archive,[],`archive ${key}`);
    assert.deepEqual(after[key].master,[...rows.master,...rows.archive].sort((a,b)=>a.uid-b.uid),`master ${key}`);
  }
  return { requests:log,before:initial,after };
}
