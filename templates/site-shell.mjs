const escape=value=>value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

// blocking：在 <head> 里同步执行的脚本（宫门判定要在首帧之前做完）。写法 "gate-clock.js#entry" → data-gate="entry"。
// versions：{资源路径: 内容哈希前 10 位}，由 build-site 按 public/ 里实际文件现算；引用带 ?v= 后，文件一变版本号必变，浏览器被迫回源拉新，不吃旧缓存。
export function renderPage({title,styles,scripts,bodyAttributes,blocking=[],versions={}},body) {
  const ref=path=>versions[path]?"./"+path+"?v="+versions[path]:"./"+path;
  const tags=[
    ...styles.map(path=>'  <link rel="stylesheet" href="'+ref(path)+'">'),
    ...blocking.map(entry=>{const [path,role]=entry.split("#");return '  <script src="'+ref(path)+'"'+(role?' data-gate="'+role+'"':'')+'></script>';}),
    ...scripts.map(path=>'  <script src="'+ref(path)+'" defer></script>')
  ].join("\n");
  return [
    '<!doctype html>','<html lang="zh-CN">','<head>',
    '  <meta charset="UTF-8">','  <meta name="viewport" content="width=device-width,initial-scale=1">',
    "  <title>"+escape(title)+"</title>",tags,"</head>",
    "<body"+bodyAttributes+">",body.trim(),"</body>","</html>",""
  ].join("\n");
}
