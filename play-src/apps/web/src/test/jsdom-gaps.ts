// Browser APIs the screens use that jsdom doesn't provide. Each stub does the least that
// lets the real code run; import this file from the screen tests that need it.

// jsdom 26 has no Blob.text(); the upload screen reads quiz files with it.
if (typeof Blob.prototype.text !== "function") {
  Blob.prototype.text = function text(this: Blob) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(this);
    });
  };
}
