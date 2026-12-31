// Math Bot opens in its own narrow window, so ALEKS can stay visible beside it
document.getElementById("openBtn").addEventListener("click", async () => {
  await chrome.windows.create({
    url: chrome.runtime.getURL("options.html"),
    type: "popup",
    width: 420,
    height: 700
  });
  window.close();
});
