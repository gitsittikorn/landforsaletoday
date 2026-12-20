import { DurableObject } from 'cloudflare:workers';
import { handle } from './handler.js';
import * as store from './store.js';
import * as projects from './projects.js';

// คลาสเดียวกันใช้สองอินสแตนซ์: 'auth' และ 'projects' จึงไม่ต้องมี migration ใหม่ (ย้อน deploy ได้)
export class AuthStore extends DurableObject {
  login(credentials) {
    return store.login(this.ctx.storage, this.env, credentials);
  }
  session(token) {
    return store.sessionSeconds(this.ctx.storage, token);
  }
  logout(token) {
    return store.logout(this.ctx.storage, token);
  }
  listProjects() {
    return projects.list(this.ctx.storage);
  }
  getProject(id) {
    return projects.get(this.ctx.storage, id);
  }
  createProject(name, data) {
    return projects.create(this.ctx.storage, name, data);
  }
  saveProject(id, rev, data) {
    return projects.save(this.ctx.storage, id, rev, data);
  }
  renameProject(id, name) {
    return projects.rename(this.ctx.storage, id, name);
  }
}

export default { fetch: handle };
