/**
 * SepareKharid — receipt image compression (shared by the buyer
 * payment step in js/main.js and the admin panel in js/admin.js).
 *
 * A bank-transfer receipt photo or screenshot is downscaled on the
 * device to a small JPEG (long edge at most 800px, quality 0.8) and
 * returned as a data URL, so it can be stored on the order in
 * localStorage without blowing the storage quota. Nothing is
 * uploaded anywhere: the image stays on the device that picked it,
 * and the buyer must also send it in the DM (the site cannot
 * receive the image itself).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SepareKharidReceipt = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var MAX_DIM = 800;
  /* Keep a single receipt well under the ~5MB localStorage quota. */
  var MAX_DATA_URL_LENGTH = 450000;

  /**
   * compressImageFile(file, callback) — callback(err, dataUrl).
   * err is an Error with message NOT_IMAGE, READ_FAILED or
   * DECODE_FAILED. The data URL is always image/jpeg.
   */
  function compressImageFile(file, callback) {
    if (!file || !file.type || file.type.indexOf("image/") !== 0) {
      callback(new Error("NOT_IMAGE"));
      return;
    }
    if (typeof FileReader === "undefined" || typeof document === "undefined") {
      callback(new Error("READ_FAILED"));
      return;
    }
    var reader = new FileReader();
    reader.onerror = function () { callback(new Error("READ_FAILED")); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { callback(new Error("DECODE_FAILED")); };
      img.onload = function () {
        try {
          var scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
          var w = Math.max(1, Math.round(img.naturalWidth * scale));
          var h = Math.max(1, Math.round(img.naturalHeight * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL("image/jpeg", 0.8);
          if (dataUrl.length > MAX_DATA_URL_LENGTH) {
            dataUrl = canvas.toDataURL("image/jpeg", 0.6);
          }
          callback(null, dataUrl);
        } catch (e) {
          callback(e);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  return {
    compressImageFile: compressImageFile,
    MAX_DIM: MAX_DIM,
    MAX_DATA_URL_LENGTH: MAX_DATA_URL_LENGTH
  };
});
