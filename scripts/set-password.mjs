// ตั้งรหัสผ่าน: ส่งเฉพาะแฮชไปเป็น Worker secret
//   npm run set-password -- internal        (หรือ public)
//   npm run set-password -- dev             (เขียน .dev.vars สำหรับทดสอบในเครื่อง)
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import readline from 'node:readline';
import { hashPassword } from '../worker/password.js';

const target = process.argv[2];
if (!['internal', 'public', 'dev'].includes(target)) {
  console.error('ระบุปลายทาง: internal, public หรือ dev');
  process.exit(1);
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    rl._writeToOutput = () => {}; // ไม่แสดงตัวอักษรที่พิมพ์
  });
}

if (!process.stdin.isTTY) {
  console.error('ต้องรันในเทอร์มินัลแบบโต้ตอบ');
  process.exit(1);
}
const password = await askHidden('รหัสผ่านใหม่ (อย่างน้อย 10 ตัวอักษร): ');
if (password.length < 10) {
  console.error('รหัสผ่านสั้นเกินไป');
  process.exit(1);
}
if ((await askHidden('พิมพ์อีกครั้ง: ')) !== password) {
  console.error('รหัสผ่านไม่ตรงกัน');
  process.exit(1);
}
const hash = await hashPassword(password);

if (target === 'dev') {
  writeFileSync('.dev.vars', `ADMIN_PASSWORD_HASH="${hash}"\n`);
  console.log('เขียน .dev.vars แล้ว (ไฟล์นี้อยู่ใน .gitignore)');
} else {
  const result = spawnSync('npx', ['wrangler', 'secret', 'put', 'ADMIN_PASSWORD_HASH', '--env', target], {
    input: hash, stdio: ['pipe', 'inherit', 'inherit'], shell: process.platform === 'win32',
  });
  process.exit(result.status ?? 1);
}
