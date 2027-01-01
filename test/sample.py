import json, zipfile
PID='11111111-1111-1111-1111-111111111111'
conv=[{'uuid':'c4','name':'Guessed chat','updated_at':'2026-10-01T10:00:00Z','chat_messages':[{'sender':'assistant','content':[
  {'type':'tool_use','name':'mcp__memory__memory_write','input':{'path':'/projects/'+PID+'/areas/a.md'}}]}]},{"uuid":"c1","name":"Offline reader idea","updated_at":"2026-12-31T23:30:00Z","project_uuid":"p1","chat_messages":[
 {"sender":"human","created_at":"2026-12-31T23:30:00Z","content":[{"type":"text","text":"Can I read chats offline? <img src=x onerror=alert(1)>"}]},
 {"sender":"assistant","created_at":"2026-12-31T23:31:00Z","content":[{"type":"text","text":"**Yes.** Example:\n\n```js\nconsole.log('hi')\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |"}]}]},
 {"uuid":"c2","name":"اردو گفتگو","updated_at":"2026-11-01T10:00:00Z","chat_messages":[{"sender":"human","text":"سلام، یہ ایک آزمائش ہے","content":[]}]}]
proj=[{"uuid":"p1","name":"Application","description":"My apps","prompt_template":"Be simple","docs":[{"filename":"notes.md","content":"# Notes"}]}]
def write(name,user,email,conv,proj):
    for c in conv: c['account']={'uuid':user}
    with zipfile.ZipFile('test/'+name,'w') as z:
        z.writestr('users.json',json.dumps([{'uuid':user,'full_name':'Test','email_address':email}]))
        z.writestr('conversations.json',json.dumps(conv)); z.writestr('projects.json',json.dumps(proj))
proj.append({'uuid':PID,'name':'Learning','prompt_template':'','docs':[]})
write('sample.zip','u1','first@example.com',conv,proj)
write('sample2.zip','u2','second@example.com',
  [{'uuid':'c3','name':'Second account chat','updated_at':'2026-12-01T10:00:00Z','chat_messages':[{'sender':'human','text':'hello','content':[]}]}],
  [{'uuid':'p2','name':'Work','prompt_template':'','docs':[]}])
