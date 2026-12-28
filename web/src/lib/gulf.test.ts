// Unit tests for the Gulf-specific formatting, run with Node's built-in test runner: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatPrice, hijriDate, hijriInstant } from "./format.ts";
import { whatsappNumber, whatsappUrl } from "./whatsapp.ts";

test("WhatsApp numbers get the country code of the clinic's city when typed locally", () => {
  assert.equal(whatsappNumber("+966 50 123 4567", "Asia/Riyadh"), "966501234567");
  assert.equal(whatsappNumber("0501234567", "Asia/Riyadh"), "966501234567");
  assert.equal(whatsappNumber("050 123 4567", "Asia/Dubai"), "971501234567");
  assert.equal(whatsappNumber("010 1234 5678", "Africa/Cairo"), "201012345678");
  assert.equal(whatsappNumber("33123456", "Asia/Qatar"), "97433123456");
  assert.equal(whatsappNumber("00966501234567", "Africa/Cairo"), "966501234567"); // already international
});

test("the WhatsApp link carries the message, encoded", () => {
  const url = new URL(whatsappUrl("+201012345678", "Africa/Cairo", "مرحبًا Layla, 10:00 & more"));
  assert.equal(url.origin + url.pathname, "https://wa.me/201012345678");
  assert.equal(url.searchParams.get("text"), "مرحبًا Layla, 10:00 & more");
});

test("Hijri dates (Umm al-Qura) for Gulf clinics only", () => {
  assert.equal(hijriDate("2027-02-08", "Asia/Riyadh", "en"), "Ramadan 1, 1448 AH");
  assert.equal(hijriDate("2027-02-08", "Asia/Riyadh", "ar"), "١ رمضان ١٤٤٨ هـ");
  assert.equal(hijriDate("2027-02-08", "Asia/Dubai", "en"), "Ramadan 1, 1448 AH");
  assert.equal(hijriDate("2027-02-08", "Africa/Cairo", "en"), ""); // Egypt: Gregorian only
});

test("a visit's Hijri date follows the clinic's calendar day, not UTC", () => {
  // 22:30 UTC on 7 Feb is already 01:30 on 8 Feb in Riyadh: 1 Ramadan there.
  assert.equal(hijriInstant("2027-02-07T22:30:00Z", "Asia/Riyadh", "en"), "Ramadan 1, 1448 AH");
});

test("prices are in the clinic's currency", () => {
  assert.match(formatPrice(200, "Asia/Riyadh", "en"), /SAR/);
  assert.match(formatPrice(300, "Asia/Dubai", "en"), /AED/);
  assert.match(formatPrice(300, "Africa/Cairo", "en"), /EGP/);
  assert.match(formatPrice(200, "Asia/Riyadh", "ar"), /ر\.س/);
});
