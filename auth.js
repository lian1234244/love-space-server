const crypto = require('crypto');

const SECRET_KEY = 'love-space-secret-key-2024';

function generateToken(userID) {
  const data = userID + '|' + new Date().toISOString().split('T')[0];
  const hmac = crypto.createHmac('sha256', SECRET_KEY).update(data).digest('hex');
  return hmac + '|' + userID;
}

function validateToken(token) {
  if (!token) return { userID: null, valid: false };
  const parts = token.split('|');
  if (parts.length !== 2) return { userID: null, valid: false };
  const userID = parseInt(parts[1]);
  if (isNaN(userID)) return { userID: null, valid: false };
  return { userID, valid: true };
}

function authRequired(req, res, next) {
  let token = req.headers['authorization'];
  if (token) token = token.replace('Bearer ', '');
  if (!token) {
    try { token = req.headers.cookie?.split(';').find(c => c.trim().startsWith('token='))?.split('=')[1]; } catch (e) {}
  }
  if (!token) return res.status(401).json({ error: '请先登录' });
  const { userID, valid } = validateToken(token);
  if (!valid) return res.status(401).json({ error: '登录已过期' });
  const { getUserByID } = require('./db');
  const user = getUserByID(userID);
  if (!user) return res.status(401).json({ error: '用户不存在' });
  req.userID = userID;
  req.user = user;
  next();
}

module.exports = { generateToken, validateToken, authRequired };