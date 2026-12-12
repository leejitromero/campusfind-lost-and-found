import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fixture, report, ownership, TEST_PASSWORD } from "../scripts/fixtures.js";
import { preparePhoto, MAX_UPLOAD_BYTES } from "../src/services/photos.js";
import { createItem, editItem, deleteItem, submitClaim } from "../src/services/items.js";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/db/index.js";
const image = (format = "png") => sharp({ create: { width: 1700, height: 900, channels: 4, background: "#527dbe" } })[format]().toBuffer();
const upload = async (format) => ({ base64: (await image(format)).toString("base64") });
const isolated = (name, fn) => test(name, async () => {
  const f = await fixture();
  try { await fn(f); } finally { await f.db.close(); }
});

test("photo upload decodes JPEG, PNG and WebP, bounds size and strips EXIF", async () => {
  for (const format of ["jpeg", "png", "webp"]) {
    const result = await preparePhoto(await upload(format));
    const bytes = Buffer.from(result.base64, "base64"), meta = await sharp(bytes).metadata();
    assert.equal(meta.format, "jpeg");
    assert.ok(meta.width <= 1280 && meta.height <= 1280 && bytes.length <= 256 * 1024);
  }
  const input = await sharp(await image("jpeg")).withMetadata({ orientation: 6 }).toBuffer();
  const result = await preparePhoto({ base64: input.toString("base64") });
  const meta = await sharp(Buffer.from(result.base64, "base64")).metadata();
  assert.equal(meta.exif, undefined);
  assert.equal(meta.orientation, undefined);
  assert.ok(meta.height > meta.width, "EXIF orientation is applied before metadata removal");
});
test("photo upload rejects forged formats, corrupt bytes, invalid base64 and excessive dimensions", async () => {
  const oversizedPixels = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: "white" } }).png().toBuffer();
  for (const data of [null, {}, {base64:""}, {base64:"not base64!"},
    {base64:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64")},
    {base64:Buffer.from([255,216,255,1,2,3]).toString("base64")},
    {base64:oversizedPixels.toString("base64")},
    {base64:"R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"}]) {
    await assert.rejects(() => preparePhoto(data), { status: 400 });
  }

});
test("photo upload rejects a payload above the decoded 2 MiB limit", async () => {
  await assert.rejects(() => preparePhoto({base64:Buffer.alloc(MAX_UPLOAD_BYTES + 1).toString("base64")}), {status:413});
});
isolated("item and photo save atomically; optional URL and no-photo reports still work", async (f) => {
  const item = await createItem(f.db, f.member, report({image_upload:await upload()}));
  assert.match(item.image_url, /^\/media\/items\/[a-f0-9-]+\.jpg$/);
  assert.equal((await f.db.get("SELECT COUNT(*) n FROM item_photos")).n, 1);
  assert.equal((await createItem(f.db, f.member, report())).image_url, "");
  assert.equal((await createItem(f.db, f.member, report({image_url:"https://example.com/item.jpg"}))).image_url, "https://example.com/item.jpg");
  const before = (await f.db.get("SELECT COUNT(*) n FROM items")).n;
  await assert.rejects(() => createItem(f.db, f.member, report({image_url:item.image_url})), {status:400});
  await assert.rejects(() => createItem(f.db, f.member, report({image_upload:{base64:"invalid"}})), {status:400});
  assert.equal((await f.db.get("SELECT COUNT(*) n FROM items")).n, before);
  assert.equal((await f.db.get("SELECT COUNT(*) n FROM item_photos")).n, 1);
});
isolated("replace, preserve and remove photos without orphan rows; foreign image paths are rejected", async (f) => {
  let item = await createItem(f.db, f.member, report({image_upload:await upload()}));
  const first = item.image_url;
  item = await editItem(f.db, f.member, item.id, {...report(),...item,title:"Updated report"});
  assert.equal(item.image_url, first);
  const replacement = await upload();
  await assert.rejects(() => editItem(f.db, f.other, item.id, {...report(),...item,image_upload:replacement}), {status:403});
  item = await editItem(f.db, f.member, item.id, {...report(),...item,image_url:"",image_upload:await upload("webp")});
  assert.notEqual(item.image_url, first);
  assert.equal((await f.db.get("SELECT COUNT(*) n FROM item_photos")).n,1);
  const second = await createItem(f.db,f.other,report({image_upload:await upload()}));
  await assert.rejects(() => editItem(f.db,f.member,item.id,{...report(),...item,image_url:second.image_url}),{status:400});
  await editItem(f.db,f.member,item.id,{...report(),...item,image_url:""});
  assert.equal((await f.db.get("SELECT COUNT(*) n FROM item_photos WHERE item_id=?",[item.id])).n,0);
  await deleteItem(f.db,f.other,second.id);
  assert.equal((await f.db.get("SELECT COUNT(*) n FROM item_photos")).n,0);
});
isolated("claim history locks uploaded photos against replacement and removal", async (f) => {
  const item = await createItem(f.db,f.member,report({image_upload:await upload()}));
  await submitClaim(f.db,f.other,item.id,ownership());
  await assert.rejects(() => editItem(f.db,f.staff,item.id,{...report(),...item,image_url:""}),{status:409});
  await assert.rejects(() => deleteItem(f.db,f.staff,item.id),{status:409});
  assert.equal((await f.db.get("SELECT image_url FROM items WHERE id=?",[item.id])).image_url,item.image_url);
  assert.equal((await f.db.get("SELECT COUNT(*) n FROM item_photos")).n,1);
});
isolated("HTTP upload enforces login and CSRF; media serves real JPEG with safe headers", async (f) => {
  const app = await createApp({db:f.db,secret:"test-photo-secret-".repeat(3),origin:"http://localhost:3000"});
  const server=app.listen(0,"127.0.0.1"); await once(server,"listening");
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=(url,body,headers={})=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
  try {
    const body=report({image_upload:await upload()});
    assert.equal((await post("/api/items",body)).status,401);
    const login=await post("/api/auth/login",{email:f.member.email,password:TEST_PASSWORD});
    const cookie=login.headers.get("set-cookie").split(";")[0], {csrf}=await login.json();
    assert.equal((await post("/api/items",body,{cookie})).status,403);
    const response=await post("/api/items",body,{cookie,"X-CSRF-Token":csrf});
    assert.equal(response.status,201);
    const item=await response.json(), photo=await fetch(base+item.image_url);
    assert.equal(photo.status,200);
    assert.equal(photo.headers.get("content-type"),"image/jpeg");
    assert.equal(photo.headers.get("x-content-type-options"),"nosniff");
    const bytes=Buffer.from(await photo.arrayBuffer());
    assert.equal((await sharp(bytes).metadata()).format,"jpeg");
    assert.equal((await fetch(base+"/media/items/nope.svg")).status,404);
    assert.equal((await post("/api/items",report({image_upload:{base64:"A".repeat(3200000)}}),{cookie,"X-CSRF-Token":csrf})).status,413);
    await deleteItem(f.db,f.member,item.id);
    assert.equal((await fetch(base+item.image_url)).status,404);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
test("uploaded photo survives closing and reopening the SQLite database", async () => {
  const dir=await mkdtemp(path.join(tmpdir(),"campusfind-photo-")), filename=path.join(dir,"photo.db");
  let db;
  try {
    db=await openDatabase({filename});
    await db.run("INSERT INTO users(id,name,email,password_hash,role) VALUES(1,'Persisted Member','p@example.com','unused','member')");
    const item=await createItem(db,{id:1,role:"member"},report({image_upload:await upload()}));
    const before=await db.get("SELECT * FROM item_photos");
    await db.close(); db=await openDatabase({filename});
    assert.deepEqual(await db.get("SELECT * FROM item_photos"),before);
    assert.equal((await db.get("SELECT image_url FROM items WHERE id=?",[item.id])).image_url,item.image_url);
    assert.equal((await db.all("PRAGMA foreign_key_check")).length,0);
  } finally { await db?.close(); await rm(dir,{recursive:true,force:true}); }
});
