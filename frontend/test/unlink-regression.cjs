const fs=require('fs'),assert=require('node:assert/strict')
const text=fs.readFileSync('frontend/src/workspace/Workspace.vue','utf8')
const source=text.slice(text.indexOf('async function unlinkNote('),text.indexOf('\nfunction removeActiveNote'))
const ts=require('typescript')
const js=ts.transpile(source)
async function run(){
const topics=[{id:'a',notes:[{id:'n'},{id:'m'}]},{id:'b',notes:[]}],standaloneNotes=[]
const unlinkingNoteIds={value:new Set()},edges={value:[{source:'a',target:'n'}]}
const fn=new Function('wormholeOpen','branchAnimating','unlinkingNoteIds','topics','findNode','preservePositionsOnNextRefresh','edges','standaloneNotes','nextTick','setNewNotePosition',js+';return unlinkNote')({value:false},{value:false},unlinkingNoteIds,topics,()=>({position:{x:1,y:2}}),()=>{},edges,standaloneNotes,async()=>{},()=>{})
await Promise.all([fn('a','n'),fn('a','n'),fn('a','n')])
assert.deepEqual(topics[0].notes.map(n=>n.id),['m'])
assert.deepEqual(standaloneNotes.map(n=>n.id),['n'])
assert.equal(unlinkingNoteIds.value.size,0)
const p=fn('a','m');topics[0].notes.unshift({id:'other'});await p
assert.deepEqual(topics[0].notes.map(n=>n.id),['other'])
assert.equal(new Set(standaloneNotes.map(n=>n.id)).size,2)
console.log('PASS repeated unlink and concurrent index change')
}
run().catch(e=>{console.error(e);process.exitCode=1})

