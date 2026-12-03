import {readFile,writeFile} from "node:fs/promises";
const source=new URL("./public/roles.json",import.meta.url);
const roles=JSON.parse(await readFile(source,"utf8"));
await writeFile(new URL("./public/role-registry.js",import.meta.url),
  "// Generated from roles.json.\nwindow.chituRoleRegistry="+JSON.stringify(roles)+";\n");
