// Explicitly allow public profile attributes; sensitive fields are server-owned.
function profileUpdate(body) {
  const update = {};
  for (const key of ["name", "about", "profilePic"]) {
    if (typeof body?.[key] === "string") update[key] = body[key];
  }
  return update;
}
module.exports = { profileUpdate };
