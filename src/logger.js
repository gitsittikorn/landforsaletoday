'use strict';
const fs = require('fs');
const path = require('path');

/** ปกปิดค่าที่อาจเป็น token ก่อนเขียน log */
const redact = (s) =>
  String(s)
    .replace(/Bearer\s+[\w.\-]+/gi, 'Bearer [ปกปิด]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[ปกปิด]')
    .replace(/((?:token|password|code|state)=)[^&\s]+/gi, '$1[ปกปิด]');

function createLogger(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `run-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  const write = (level, message) => {
    const line = `${new Date().toISOString()} ${level} ${redact(message)}`;
    console.log(line);
    fs.appendFileSync(file, line + '\n', 'utf8');
  };
  return { info: (m) => write('INFO ', m), warn: (m) => write('WARN ', m), error: (m) => write('ERROR', m) };
}

module.exports = { createLogger, redact };
