import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
import"./chunks/chunk-7X6TZ6D2.mjs";import{existsSync as y,mkdirSync as b,readFileSync as m,writeFileSync as v}from"node:fs";import{dirname as k,join as r,resolve as A}from"node:path";import{fileURLToPath as _}from"node:url";var p=["cursor","codex","gemini"],S="<!-- designhub -->",$=`${S}
## Design system (DesignHub)

This repo's design system lives in \`design/\` (in a monorepo, in each folder that designhub.json lists). Humans approve it in DesignHub Review.

- Call \`design_manifest\` first, then pull only the slice you need (\`design_tokens\`, \`design_component\`, \`design_find\`).
- Style UI with tokens only: CSS var = \`--\` + token name with dots as dashes. No raw colors, px font sizes, off-scale spacing, radius or durations.
- Never edit \`design/\` by hand or from the shell. Change the system only with \`design_propose\`; it goes to review.
- Run \`design_check\` on the UI files you changed before you finish. A raw value needs \`designhub-ignore[rule]: reason\`.
- When something you use is deprecated, \`design_migrate\` rewrites it to its replacement.
`,l=s=>{try{return JSON.parse(m(s,"utf8"))}catch{return{}}},u=(s,e)=>(b(k(s),{recursive:!0}),v(s,e),s),f=s=>{let e=y(s)?m(s,"utf8"):"";if(!e.includes(S))return u(s,`${e?`${e.trimEnd()}

`:""}${$}`)},w=s=>({command:"node",mcpArgs:[r(s,"mcp.mjs")],hook:(e,i)=>`node "${r(s,"hook.mjs")}" ${e} --agent=${i}`});function x(s,e,i){let d=typeof i=="string"?w(i):i,g=d.command,h=d.hook,c=[];if(s==="cursor"){let o=r(e,".cursor/mcp.json"),n=l(o);n.mcpServers={...n.mcpServers,designhub:{command:g,args:d.mcpArgs}},c.push(u(o,`${JSON.stringify(n,null,2)}
`)),c.push(u(r(e,".cursor/rules/designhub.mdc"),`---
description: DesignHub design system rules
alwaysApply: true
---
${$}`))}if(s==="codex"){let o=r(e,".codex/config.toml"),n=y(o)?m(o,"utf8"):"";n.includes("[mcp_servers.designhub]")||c.push(u(o,`${n?`${n.trimEnd()}

`:""}[mcp_servers.designhub]
command = "${g}"
args = [${d.mcpArgs.map(a=>JSON.stringify(a)).join(", ")}]
`));let t=a=>[{type:"command",command:h(a,"codex"),timeout:30}];c.push(u(r(e,".codex/hooks.json"),`${JSON.stringify({hooks:{SessionStart:[{hooks:t("session-start")}],PreToolUse:[{matcher:"^(apply_patch|Edit|Write)$",hooks:t("pre-edit")},{matcher:"^Bash$",hooks:t("pre-bash")}],PostToolUse:[{matcher:"^(apply_patch|Edit|Write)$",hooks:t("post-edit")},{matcher:"^Bash$",hooks:t("post-bash")}],Stop:[{hooks:t("stop")}]}},null,2)}
`)),c.push(f(r(e,"AGENTS.md")))}if(s==="gemini"){let o=r(e,".gemini/settings.json"),n=l(o),t=a=>[{type:"command",name:`designhub-${a}`,command:h(a,"gemini"),timeout:3e4}];n.mcpServers={...n.mcpServers,designhub:{command:g,args:d.mcpArgs}},n.hooks={...n.hooks,SessionStart:[{hooks:t("session-start")}],BeforeTool:[{matcher:"^(write_file|replace)$",hooks:t("pre-edit")},{matcher:"^run_shell_command$",hooks:t("pre-bash")}],AfterTool:[{matcher:"^run_shell_command$",hooks:t("post-bash")}]},c.push(u(o,`${JSON.stringify(n,null,2)}
`)),c.push(f(r(e,"GEMINI.md")))}return c.filter(o=>!!o)}if(process.argv[1]&&/setup\.(mjs|ts|js)$/.test(process.argv[1])){let[s,e]=process.argv.slice(2);if(!p.includes(s))console.log(`usage: node setup.mjs <${p.join("|")}> [project dir]`),process.exitCode=1;else{let i=x(s,A(e??"."),k(_(import.meta.url)));console.log(i.length?`wrote ${i.join(", ")}`:"already set up"),s==="cursor"&&console.log("Cursor gets the MCP server and rules. Guard hooks run in CI (bezdock/designhub/check@v1).")}}export{p as AGENTS,$ as RULES,w as distRunner,x as setup};
