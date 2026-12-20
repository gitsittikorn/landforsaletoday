// API จัดการโครงการ เปิดเฉพาะ environment ที่ตั้ง PROJECTS = "1" (internal) และต้องมี session แล้ว
import project from '../web/project.js';
import { cleanName } from './projects.js';

const MAX_ASSETS = 20 * 1024 * 1024;
const MAX_JSON = 1024 * 1024; // ค่าใน Durable Object รับได้ไม่เกิน 2 MB
const ID = /^[a-z0-9-]{1,40}$/;

export const isProjectPath = (path) => /^\/api\/(projects|assets)(\/|$)/.test(path);

export async function projectApi(request, env, path, reply) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  const json = (body, status = 200) => reply(JSON.stringify(body), { status, headers });
  const missing = () => json({ error: 'not-found' }, 404);
  if (env.PROJECTS !== '1') return missing();
  const post = request.method === 'POST';
  const [, , kind, id, extra] = path.split('/');
  if (extra !== undefined || (id !== undefined && !ID.test(id))) return missing();

  if (kind === 'assets') {
    if (post && !id) {
      const body = await request.arrayBuffer();
      if (body.byteLength > MAX_ASSETS) return json({ error: 'too-large' }, 413);
      const key = crypto.randomUUID();
      await env.MAP_DATA.put('assets:' + key, body);
      return json({ key });
    }
    const data = !post && id && (await env.MAP_DATA.get('assets:' + id, 'stream'));
    return data ? reply(data, { headers }) : missing();
  }

  const store = env.AUTH.get(env.AUTH.idFromName('projects'));
  if (!post) {
    if (!id) return json(await store.listProjects());
    const record = await store.getProject(id);
    return record ? json(record) : missing();
  }

  const text = await request.text();
  if (text.length > MAX_JSON) return json({ error: 'too-large' }, 413);
  let body, name, editing;
  try {
    body = JSON.parse(text);
    editing = Boolean(id) && Number.isInteger(body.rev); // บันทึกการแก้ไขข้อมูล ไม่ใช่เปลี่ยนชื่อ
    name = editing ? null : cleanName(body.name);
    if (body.project) project.validate(body.project);
  } catch {
    return json({ error: 'invalid' }, 400);
  }
  if ((!name && !editing) || (body.project && !ID.test(body.assetsKey))) return json({ error: 'invalid' }, 400);
  if (editing) {
    const data = body.project ? { project: body.project, assetsKey: body.assetsKey } : null;
    const saved = await store.saveProject(id, body.rev, data);
    return saved ? json(saved, saved.conflict ? 409 : 200) : missing();
  }
  if (id) {
    const saved = await store.renameProject(id, name);
    return saved ? json(saved) : missing();
  }
  const data = body.project ? { project: body.project, assetsKey: body.assetsKey } : {};
  const saved = await store.createProject(name, data);
  return saved ? json(saved) : json({ error: 'too-many' }, 409);
}
