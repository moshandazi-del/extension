// The web app URL is kept in server-url.txt
const form = document.getElementById("inputArea");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("sendBtn");
const messagesEl = document.getElementById("messages");
const userEl = document.getElementById("user");

let signedIn = false;
let busy = false;

function updateInput() {
  inputEl.disabled = !signedIn;
  sendBtn.disabled = !signedIn || busy;
}

function addMessage(text, who) {
  const div = document.createElement("div");
  div.className = "msg " + who;
  div.textContent = text; // textContent prevents HTML injection
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}

// A random secret that ties saved memory to this Chrome profile
async function getMemoryId() {
  let { memoryId } = await chrome.storage.sync.get("memoryId");
  if (!memoryId) {
    memoryId = crypto.randomUUID();
    await chrome.storage.sync.set({ memoryId });
  }
  return memoryId;
}

async function getServerUrl() {
  const file = await fetch(chrome.runtime.getURL("server-url.txt"));
  const url = (await file.text()).trim();
  if (!url.startsWith("https://script.google.com/")) {
    throw new Error("Paste your web app URL into server-url.txt, then reload the extension.");
  }
  return url;
}

// Sends the school email of the signed-in Chrome profile with every request
async function api(action, extra) {
  const serverUrl = await getServerUrl();
  const { email } = await chrome.identity.getProfileUserInfo({ accountStatus: "ANY" });
  if (!email) throw new Error("Sign in to Chrome with your school account first.");

  let data;
  try {
    // text/plain and no cookies keep Apps Script requests simple
    const res = await fetch(serverUrl, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...extra, action, email, memoryId: await getMemoryId() })
    });
    data = await res.json();
  } catch {
    throw new Error("Could not reach the server. Check the URL and the access setting.");
  }
  if (data.error) throw new Error(data.error);
  return data;
}

const ALEKS_URLS = ["https://aleks.com/*", "https://*.aleks.com/*"];

const BLOCKS = {
  multiple: { show: "Math Bot is off while more than one ALEKS tab is open.", note: "Blocked: more than one ALEKS tab open" },
  hidden: { show: "Keep ALEKS visible in its own window, next to Math Bot, then ask again.", note: "Blocked: ALEKS tab not visible" },
  capture: { show: "Math Bot couldn't check the ALEKS page. Make sure that window isn't minimized.", note: "Blocked: ALEKS page could not be captured" }
};

// Runs only when a question is sent. Returns {} if ALEKS isn't open,
// {image} with a picture of the ALEKS page, or {blocked} with the reason.
async function aleksCheck() {
  const tabs = await chrome.tabs.query({ url: ALEKS_URLS });
  if (tabs.length === 0) return {};
  if (tabs.length > 1) return { blocked: "multiple" };

  const tab = tabs[0];
  if (!tab.active) return { blocked: "hidden" };

  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 60 });
  } catch (err) {
    console.error(err);
    return { blocked: "capture" };
  }

  // If the student switched tabs during the capture, throw the picture away
  const after = await chrome.tabs.query({ url: ALEKS_URLS });
  if (after.length !== 1 || after[0].id !== tab.id || !after[0].active) return { blocked: "hidden" };

  return { image: dataUrl.split(",")[1] };
}

async function init() {
  try {
    const me = await api("session");
    userEl.textContent = `Signed in as ${me.name} (${me.email})`;
    signedIn = true;
    for (const item of me.history || []) {
      addMessage(item.text, item.role === "user" ? "user" : "bot");
    }
    if (!me.history?.length) addMessage("Ask a math question, and I'll help you work out the answer yourself.", "bot");
  } catch (err) {
    userEl.textContent = "Could not connect";
    addMessage(err.message, "bot");
  }
  updateInput();
  inputEl.focus();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = inputEl.value.trim();
  if (!text || !signedIn || busy) return;

  busy = true;
  updateInput();
  inputEl.value = "";
  addMessage(text, "user");
  const pending = addMessage("Thinking...", "bot");

  try {
    const check = await aleksCheck();
    if (check.blocked) {
      pending.textContent = BLOCKS[check.blocked].show;
      await api("event", { note: BLOCKS[check.blocked].note, message: text });
    } else {
      const data = await api("chat", { message: text, image: check.image });
      pending.textContent = data.blocked || data.reply;
    }
  } catch (err) {
    pending.textContent = "Error: " + err.message;
    if (!inputEl.value) inputEl.value = text;
  }

  messagesEl.scrollTop = messagesEl.scrollHeight;
  busy = false;
  updateInput();
  inputEl.focus();
});

init();
