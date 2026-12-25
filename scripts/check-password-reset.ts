import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTH_RATE_LIMIT, mapAuthError } from "../src/lib/authErrors";

// Дахин илгээх хязгаарлалтын мессеж монголоор, тодорхой гарна.
assert.equal(
  mapAuthError({ message: "For security purposes, you can only request this after 51 seconds." }),
  AUTH_RATE_LIMIT,
);
assert.equal(mapAuthError({ message: "email rate limit exceeded", status: 429 }), AUTH_RATE_LIMIT);

// Нууц үг мартсан хэсэг нэвтрээгүй үед profiles уншихгүй, имэйл бүртгэлтэй эсэхийг илчлэхгүй.
const login = readFileSync("src/app/login/page.tsx", "utf8");
const forgot = login.slice(
  login.indexOf("const handleForgotPassword"),
  login.indexOf("const handleSubmit"),
);
assert.ok(forgot.length > 0);
assert.ok(!forgot.includes('.from("profiles")'), "forgot password must not read profiles");
assert.ok(forgot.includes("resetPasswordForEmail"));
assert.ok(forgot.includes("Хэрэв энэ имэйл бүртгэлтэй бол"));
assert.ok(!forgot.includes("бүртгэлгүй байна"));

console.log("password reset checks passed");
