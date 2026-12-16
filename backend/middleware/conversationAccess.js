const jwt = require("jsonwebtoken");

const isId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

function socketIdentity(token, secret = process.env.JWT_SECRET) {
  if (typeof token !== "string" || !secret) return null;
  try {
    const id = jwt.verify(token, secret, { algorithms: ["HS256"] })?.user?.id;
    return isId(id) ? id : null;
  } catch {
    return null;
  }
}

function conversationFilter(id, userId) {
  return isId(id) && isId(userId) ? { _id: id, members: userId } : null;
}

function mayDeleteFrom(message, userId, memberIds, requested) {
  if (!message || !Array.isArray(requested) || !requested.length || !memberIds.includes(userId)) return false;
  if (requested.some(id => !memberIds.includes(id))) return false;
  return requested.every(id => id === userId) || String(message.senderId) === userId;
}

module.exports = { isId, socketIdentity, conversationFilter, mayDeleteFrom };
