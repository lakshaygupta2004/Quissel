const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { socketIdentity, conversationFilter, mayDeleteFrom } = require("../middleware/conversationAccess");

const a = "aaaaaaaaaaaaaaaaaaaaaaaa";
const b = "bbbbbbbbbbbbbbbbbbbbbbbb";
const room = "cccccccccccccccccccccccc";

test("socket identity is verified from signed token, never caller-provided user ID", () => {
  const secret = "local-test-secret";
  assert.equal(socketIdentity(jwt.sign({ user: { id: a } }, secret), secret), a);
  assert.equal(socketIdentity(a, secret), null);
  assert.equal(socketIdentity(jwt.sign({ user: { id: b } }, "wrong"), secret), null);
});
test("conversation filters require valid authenticated membership", () => {
  assert.deepEqual(conversationFilter(room, a), { _id: room, members: a });
  assert.equal(conversationFilter(room, null), null);
  assert.equal(conversationFilter("invalid", a), null);
});
test("only sender may delete for other conversation members", () => {
  const message = { senderId: a };
  assert.equal(mayDeleteFrom(message, b, [a, b], [b]), true);
  assert.equal(mayDeleteFrom(message, b, [a, b], [a, b]), false);
  assert.equal(mayDeleteFrom(message, a, [a, b], [a, b]), true);
  assert.equal(mayDeleteFrom(message, a, [a, b], [room]), false);
});
