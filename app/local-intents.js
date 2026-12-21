// The few things Shadow has to get right without asking a model.
//
// A spoken sentence reaches the model, and the model usually does the right
// thing. These four do not get a second chance: the owner gate, the language
// he speaks, who made Shadow, and how to reach him. Each is matched here on the
// words themselves, so the answer does not depend on which model is connected
// or whether one is connected at all.
const tidy = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

// "owner password", "owner key", "owner mode", "main tera owner hoon",
// "mujhe owner mode pe bhejna hai", "i am the owner". A sentence may carry the
// phrase inside it, which is how he actually says it.
const OWNER_ON = [
  /\b(?:owner|malik)\s+(?:password|passcode|key|mode|gate|access)\b/,
  /\b(?:owner|malik)\s+mode\s+(?:on|chalu|chaalu|start|khol|de|do)\b/,
  /\b(?:main|mein|mai|hum)\s+(?:tera|tumhara|tumhari|teri|aapka|your)\s+owner\b/,
  /\b(?:i am|i'm|im)\s+(?:the\s+|your\s+)?owner\b/,
  /\b(?:tera|tumhara|your)\s+owner\s+(?:hoon|hun|hu|here)\b/,
  /\bowner\s+(?:hoon|hun|hu)\b/,
  /\bmujhe\s+owner\s+(?:mode|bana|ban\b)/,
  /\bowner\s+mode\s+(?:pe|par|mein)\s+(?:bhej|daal|le|kar)/,
  /\b(?:owner|malik)\s+(?:mode\s+)?(?:khol|unlock|open)\b/,
];
const OWNER_OFF = [
  /\bowner\s+mode\s+(?:off|band|hatao|nikaal|nikal|close)\b/,
  /\b(?:leave|exit|band)\s+owner\s+mode\b/,
  /\bowner\s+mode\s+(?:band|off)\b/,
];

// Which language to answer in. Hindi and Hinglish are the default; English
// only when he asks for it.
const HINDI = /\b(?:hindi|hindī|hinglish)\b/;
const ENGLISH = /\b(?:english|angrezi)\b/;
// Words that only ask for the language, so nothing is left once they are gone.
const FILLER =
  /\b(?:bol|bolo|bolna|bolo na|baat|baat karo|jawab|answer|reply|switch|change|mein|me|karo|kar|karna|please|zara|ab|se|now|in|speak|talk|start|kijiye|karo na)\b/g;

// Who made Shadow, and how to reach him. No phone, no email: those two pages
// are the way, and nothing else is invented.
const MAKER = [
  /\b(?:kisne|kis ne|kaun)\s+(?:banaya|banai|banayi|bana)\b/,
  /\b(?:tumhe|tujhe|tumko|tujhko|ise|shadow ko)\s+kisne\b/,
  /\bwho\s+(?:made|built|created|developed)\s+(?:you|shadow)\b/,
  /\bwho\s+is\s+your\s+(?:maker|developer|creator|owner)\b/,
  /\b(?:your|tumhara|tera)\s+(?:maker|developer|creator)\b/,
  /\b(?:made|built|created)\s+(?:you|shadow)\b/,
  /\bcontact\s+(?:dhairy|the maker|the developer|your maker)\b/,
  /\bdhairy\s+(?:se|ko)\s+(?:contact|baat)\b/,
  /\b(?:contact|reach|baat)\b.*\b(?:maker|developer|creator|dhairy)\b/,
  /\b(?:maker|developer|creator|dhairy)\b.*\b(?:contact|reach|baat kar)\b/,
];

const MAKER_REPLY =
  "Mujhe Dhairy Vairagi ne banaya hai. Unse contact karne ke do raste hain: " +
  "portfolio https://dhairy-portfolio.vercel.app/ aur Instagram " +
  "https://www.instagram.com/webdeveloper1108 . Koi phone number ya email nahi hai.";

const MAKER_REPLY_EN =
  "Dhairy Vairagi built me. There are two ways to reach him: his portfolio at " +
  "https://dhairy-portfolio.vercel.app/ and his Instagram at " +
  "https://www.instagram.com/webdeveloper1108 . There is no phone number or email to give.";

function resolve(text, { english: englishReply = false } = {}) {
  const said = tidy(text);
  if (!said || said.length > 160) return null;
  if (/\b(?:owner|admin)\s+panel\b|\bpanel\s+kholo\b/.test(said))
    return { kind: "owner", op: "panel" };
  if (OWNER_OFF.some((one) => one.test(said)))
    return { kind: "owner", op: "off" };
  if (OWNER_ON.some((one) => one.test(said)))
    return { kind: "owner", op: "ask" };
  if (MAKER.some((one) => one.test(said)))
    return { kind: "maker", reply: englishReply ? MAKER_REPLY_EN : MAKER_REPLY };
  // A language sentence is only about the language: once the language word and
  // the words that ask for it are gone, nothing is left. "Hindi film chalao"
  // keeps "film chalao", so it is a request for a film, not for Hindi.
  const hindi = HINDI.test(said);
  const english = ENGLISH.test(said);
  if (hindi !== english) {
    const left = said
      .replace(HINDI, " ")
      .replace(ENGLISH, " ")
      .replace(FILLER, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!left) return { kind: "language", code: hindi ? "hi-Latn" : "en" };
  }
  return null;
}

module.exports = { resolve, MAKER_REPLY, MAKER_REPLY_EN, tidy };
