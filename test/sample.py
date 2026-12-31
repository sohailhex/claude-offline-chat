import json, zipfile
conv=[{"uuid":"c1","name":"Offline reader idea","updated_at":"2026-12-31T23:30:00Z","project_uuid":"p1","chat_messages":[
 {"sender":"human","created_at":"2026-12-31T23:30:00Z","content":[{"type":"text","text":"Can I read chats offline? <img src=x onerror=alert(1)>"}]},
 {"sender":"assistant","created_at":"2026-12-31T23:31:00Z","content":[{"type":"text","text":"**Yes.** Example:\n\n```js\nconsole.log('hi')\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |"}]}]},
 {"uuid":"c2","name":"اردو گفتگو","updated_at":"2026-11-01T10:00:00Z","chat_messages":[{"sender":"human","text":"سلام، یہ ایک آزمائش ہے","content":[]}]}]
proj=[{"uuid":"p1","name":"Application","description":"My apps","prompt_template":"Be simple","docs":[{"filename":"notes.md","content":"# Notes"}]}]
with zipfile.ZipFile('test/sample.zip','w') as z:
    z.writestr('conversations.json',json.dumps(conv)); z.writestr('projects.json',json.dumps(proj))
