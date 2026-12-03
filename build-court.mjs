import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {courtSourceDigest} from "./court-build-inputs.mjs";

const require=createRequire(import.meta.url);
const {build}=require("esbuild");
const digest=await courtSourceDigest();
await build({
  absWorkingDir:fileURLToPath(new URL(".",import.meta.url)),
  nodePaths:require.resolve.paths('three'),
  entryPoints:["court-animation.mjs"],outfile:"public/court-animation.js",
  bundle:true,format:"iife",minify:true,legalComments:"inline",
  banner:{js:"// Court source SHA-256 "+digest}
});

