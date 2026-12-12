import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
import"./chunks/chunk-7X6TZ6D2.mjs";import{existsSync as y,mkdirSync as b,readFileSync as g,writeFileSync as v}from"node:fs";import{dirname as S,join as r,resolve as _}from"node:path";import{fileURLToPath as w}from"node:url";var p=["cursor","codex","gemini"],$="<!-- designhub -->",k=`${$}
## Design system (DesignHub)

This repo's design system lives in \`design/\` (in a monorepo, in each folder that designhub.json lists). Humans approve it in DesignHub Review.

- Call \`design_manifest\` first, then pull only the slice you need (\`design_tokens\`, \`design_component\`, \`design_find\`).
- Style UI with tokens only: CSS var = \`--\` + token name with dots as dashes. No raw colors, px font sizes, off-scale spacing, radius or durations.
- Never edit \`design/\` by hand or from the shell. Change the system only with \`design_propose\`; it goes to review.
- Run \`design_check\` on the UI files you changed before you finish. A raw value needs \`designhub-ignore[rule]: reason\`.
- When something you use is deprecated, \`design_migrate\` rewrites it to its replacement.
`,l=s=>{try{return JSON.parse(g(s,"utf8"))}catch{return{}}},c=(s,e)=>(b(S(s),{recursive:!0}),v(s,e),s),f=s=>{let e=y(s)?g(s,"utf8"):"";if(!e.includes($))return c(s,`${e?`${e.trimEnd()}

`:""}${k}`)};function x(s,e,u){let a="node",h=r(u,"mcp.mjs"),m=(o,n)=>`${a} "${r(u,"hook.mjs")}" ${o} --agent=${n}`,i=[];if(s==="cursor"){let o=r(e,".cursor/mcp.json"),n=l(o);n.mcpServers={...n.mcpServers,designhub:{command:a,args:[h]}},i.push(c(o,`${JSON.stringify(n,null,2)}
`)),i.push(c(r(e,".cursor/rules/designhub.mdc"),`---
description: DesignHub design system rules
alwaysApply: true
---
${k}`))}if(s==="codex"){let o=r(e,".codex/config.toml"),n=y(o)?g(o,"utf8"):"";n.includes("[mcp_servers.designhub]")||i.push(c(o,`${n?`${n.trimEnd()}

`:""}[mcp_servers.designhub]
command = "${a}"
args = [${JSON.stringify(h)}]
`));let t=d=>[{type:"command",command:m(d,"codex"),timeout:30}];i.push(c(r(e,".codex/hooks.json"),`${JSON.stringify({hooks:{SessionStart:[{hooks:t("session-start")}],PreToolUse:[{matcher:"^(apply_patch|Edit|Write)$",hooks:t("pre-edit")},{matcher:"^Bash$",hooks:t("pre-bash")}],PostToolUse:[{matcher:"^(apply_patch|Edit|Write)$",hooks:t("post-edit")},{matcher:"^Bash$",hooks:t("post-bash")}],Stop:[{hooks:t("stop")}]}},null,2)}
`)),i.push(f(r(e,"AGENTS.md")))}if(s==="gemini"){let o=r(e,".gemini/settings.json"),n=l(o),t=d=>[{type:"command",name:`designhub-${d}`,command:m(d,"gemini"),timeout:3e4}];n.mcpServers={...n.mcpServers,designhub:{command:a,args:[h]}},n.hooks={...n.hooks,SessionStart:[{hooks:t("session-start")}],BeforeTool:[{matcher:"^(write_file|replace)$",hooks:t("pre-edit")},{matcher:"^run_shell_command$",hooks:t("pre-bash")}],AfterTool:[{matcher:"^run_shell_command$",hooks:t("post-bash")}]},i.push(c(o,`${JSON.stringify(n,null,2)}
`)),i.push(f(r(e,"GEMINI.md")))}return i.filter(o=>!!o)}if(process.argv[1]&&/setup\.(mjs|ts|js)$/.test(process.argv[1])){let[s,e]=process.argv.slice(2);if(!p.includes(s))console.log(`usage: node setup.mjs <${p.join("|")}> [project dir]`),process.exitCode=1;else{let u=x(s,_(e??"."),S(w(import.meta.url)));console.log(u.length?`wrote ${u.join(", ")}`:"already set up"),s==="cursor"&&console.log("Cursor gets the MCP server and rules. Guard hooks run in CI (bezdock/designhub/check@v1).")}}export{p as AGENTS,k as RULES,x as setup};
