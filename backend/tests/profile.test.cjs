const test = require("node:test");
const assert = require("node:assert/strict");
const { profileUpdate } = require("../middleware/profileUpdate");
const User = require("../Models/User");
test("updates only public profile fields, not password, OTP, email, or MongoDB operators", () => {
  assert.deepEqual(profileUpdate({ name: "Laksh", about: "hello", email: "new@example.com", password: "cleartext", otp: "123456", isOnline: true, $set: { password: "x" }, profilePic: {} }), { name: "Laksh", about: "hello" });
});
test("password and login OTP are excluded from default user queries", () => {
  assert.equal(User.schema.path("password").options.select, false);
  assert.equal(User.schema.path("otp").options.select, false);
});
