const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || './data';
const DB_PATH = path.join(DATA_DIR, 'love.json');

let store = { users: [], messages: [], chat_messages: [], uploads: [], anniversaries: [], next_id: 1 };

function initDB() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    try {
      store = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    } catch (e) {
      console.error('解析数据库失败:', e);
    }
  }
  if (!store.users || store.users.length === 0) {
    store.users = [
      { id: nextID(), username: 'boy', password: '2', nickname: 'boy', avatar: '', bio: '', level: 1, exp: 0 },
      { id: nextID(), username: 'girl', password: '2', nickname: 'girl', avatar: '', bio: '', level: 1, exp: 0 },
    ];
    saveDB();
  }
}

function saveDB() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(store, null, 2));
}

function nextID() {
  store.next_id = (store.next_id || 1) + 1;
  return store.next_id - 1;
}

function getUserByUsername(username) {
  return store.users.find(u => u.username === username);
}

function getUserByID(id) {
  return store.users.find(u => u.id === id);
}

function now() {
  return new Date().toISOString().replace('T', ' ').substring(0, 19);
}

module.exports = { store, initDB, saveDB, nextID, getUserByUsername, getUserByID, now };