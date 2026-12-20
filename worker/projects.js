// โครงการที่ดิน เก็บใน storage ของ Durable Object ส่วนภาพแผนที่อยู่ใน KV
// โครงการ default คือข้อมูลเดิมใน KV "data" ซึ่งไม่ถูกเขียนทับ เก็บเพิ่มเฉพาะชื่อ
import project from '../web/project.js';

const { DEFAULT_ID, DEFAULT_NAME } = project;
const PREFIX = 'project:';
const MAX_PROJECTS = 100;

export const cleanName = (name) => (typeof name === 'string' && name.trim() && name.trim().length <= 80 ? name.trim() : null);

export async function list(storage) {
  const stored = [...(await storage.list({ prefix: PREFIX })).values()];
  const main = stored.find((p) => p.id === DEFAULT_ID);
  return [
    { id: DEFAULT_ID, name: main?.name ?? DEFAULT_NAME },
    ...stored.filter((p) => p.id !== DEFAULT_ID).sort((a, b) => a.createdAt - b.createdAt).map(({ id, name }) => ({ id, name })),
  ];
}

export async function get(storage, id) {
  const record = await storage.get(PREFIX + id);
  if (id === DEFAULT_ID && !record?.project) return { id, name: record?.name ?? DEFAULT_NAME, legacy: true, rev: record?.rev ?? 0 };
  return record ?? null;
}

/** data = { project, assetsKey } เมื่อกู้คืน หรือไม่ระบุเมื่อสร้างโครงการเปล่า */
export async function create(storage, name, data = {}, now = Date.now()) {
  if ((await storage.list({ prefix: PREFIX })).size >= MAX_PROJECTS) return null;
  const id = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await storage.put(PREFIX + id, { id, name, createdAt: now, project: data.project ?? null, assetsKey: data.assetsKey ?? null });
  return { id, name };
}

/** data = { project, assetsKey } หรือ null เพื่อกลับไปใช้ข้อมูลเดิม (เฉพาะโครงการหลัก) */
export async function save(storage, id, rev, data, now = Date.now()) {
  const record = await storage.get(PREFIX + id);
  if (!record && id !== DEFAULT_ID) return null;
  if (!data && id !== DEFAULT_ID) return null;
  const current = record?.rev ?? 0;
  if (rev !== current) return { conflict: true };
  const next = { id, name: DEFAULT_NAME, createdAt: now, ...record, project: data?.project ?? null, assetsKey: data?.assetsKey ?? null, rev: current + 1 };
  await storage.put(PREFIX + id, next);
  return { id, name: next.name, rev: next.rev };
}

export async function rename(storage, id, name, now = Date.now()) {
  const record = await storage.get(PREFIX + id);
  if (!record && id !== DEFAULT_ID) return null;
  await storage.put(PREFIX + id, { createdAt: now, ...record, id, name });
  return { id, name };
}
