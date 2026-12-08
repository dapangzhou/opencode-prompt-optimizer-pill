const { ComposerPill, Plugin } = require("@opencode/plugin/gui");
const { createSignal } = require("solid-js");

const API = "http://127.0.0.1:32123";
const OPTIMIZE_TIMEOUT_MS = 200000;
const MAX_UNDO = 10;
const MAX_HISTORY = 30;

const PO_CLIENT_HEADER = "1";
const nativeFetch = globalThis.fetch.bind(globalThis);
async function poFetch(input, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("x-po-pill-client", PO_CLIENT_HEADER);
  return nativeFetch(input, { ...init, headers });
}

const MESSAGES = {
  zh: {
    "common.current": "\u5f53\u524d",
    "common.on": "\u5f00",
    "common.off": "\u5173",
    "common.enabled": "\u5f00\u542f",
    "common.disabled": "\u5173\u95ed",
    "common.unset": "\u672a\u8bbe\u7f6e",
    "common.set": "\u5df2\u8bbe\u7f6e",

    "mode.concise": "\u7b80\u6d01",
    "mode.balanced": "\u5e73\u8861",
    "mode.detailed": "\u8be6\u7ec6",
    "mode.hint.concise": "\u538b\u7f29\u5197\u4f59",
    "mode.hint.balanced": "\u63a8\u8350",
    "mode.hint.detailed": "\u5b8c\u6574\u7ed3\u6784",

    "pill.optimize": "\u63d0\u793a\u8bcd\u4f18\u5316",
    "pill.optimizeShort": "\u4f18\u5316",
    "pill.optimizeTitle": "\u63d0\u793a\u8bcd\u4f18\u5316\uff1a\u6309\u5f53\u524d\u6a21\u5f0f\u4f18\u5316\u8f93\u5165\u6846\u4e2d\u7684\u63d0\u793a\u8bcd",
    "pill.busy": "\u53d6\u6d88\u4f18\u5316 \u00b7 {0}s",
    "pill.busyShort": "\u53d6\u6d88\u00b7{0}s",
    "pill.busyTitle": "\u6b63\u5728\u4f18\u5316\u63d0\u793a\u8bcd\uff0c\u70b9\u51fb\u53d6\u6d88",
    "pill.features": "\u529f\u80fd\u9009\u62e9",
    "pill.featuresShort": "\u529f\u80fd",
    "pill.featuresTitle": "\u529f\u80fd\u9009\u62e9",
    "pill.featuresLabel": "{0}\u00b7{1}",
    "pill.featuresLabelShort": "{0}\u00b7{1}",
    "pill.undo": "\u64a4\u9500",
    "pill.undoCount": "\u64a4\u9500\u00b7{0}",
    "pill.undoTitleCount": "\u64a4\u9500\u4e0a\u6b21\u4f18\u5316\uff08\u8fd8\u53ef\u64a4\u9500 {0} \u6b65\uff09",
    "pill.undoTitleNone": "\u6ca1\u6709\u53ef\u64a4\u9500\u7684\u4f18\u5316",

    "row.concise": "\u7b80\u6d01\u6a21\u5f0f",
    "row.balanced": "\u5e73\u8861\u6a21\u5f0f",
    "row.detailed": "\u8be6\u7ec6\u6a21\u5f0f",
    "row.send": "\u4f18\u5316\u5e76\u53d1\u9001",
    "row.sendDetail": "\u4f7f\u7528\u5f53\u524d\u6a21\u5f0f",
    "row.extra": "\u81ea\u5b9a\u4e49\u8981\u6c42\u2026",
    "row.preview": "\u66ff\u6362\u524d\u9884\u89c8",
    "row.history": "\u5386\u53f2\u8bb0\u5f55\u2026",
    "row.advanced": "\u66f4\u591a\u8bbe\u7f6e\u2026",

    "advanced.title": "\u66f4\u591a\u8bbe\u7f6e",
    "advanced.extra": "\u81ea\u5b9a\u4e49\u8981\u6c42\u2026",
    "advanced.preview": "\u66ff\u6362\u524d\u9884\u89c8",
    "advanced.sendPreview": "\u53d1\u9001\u524d\u9884\u89c8",
    "advanced.language": "\u754c\u9762\u8bed\u8a00 / Language",
    "advanced.historyActions": "\u5386\u53f2\u64cd\u4f5c\u2026",
    "advanced.historyActionsDesc": "\u9009\u62e9\u5386\u53f2\u6761\u76ee\u540e\u6062\u590d\u3001\u590d\u5236\u6216\u5220\u9664",
    "advanced.exportHistory": "\u5bfc\u51fa\u5386\u53f2\u2026",
    "advanced.exportHistoryDesc": "\u5c06\u5168\u90e8\u5386\u53f2\u590d\u5236\u4e3a JSON",
    "advanced.importHistory": "\u5bfc\u5165\u5386\u53f2\u2026",
    "advanced.importHistoryDesc": "\u7c98\u8d34 JSON \u5e76\u5408\u5e76\u53bb\u91cd",
    "advanced.deleteLatest": "\u5220\u9664\u6700\u8fd1\u4e00\u6761\u5386\u53f2\u2026",
    "advanced.deleteLatestDesc": "\u5220\u9664\u65f6\u95f4\u6700\u65b0\u7684\u4e00\u6761\u8bb0\u5f55",
    "advanced.retry": "\u91cd\u8bd5\u4e0a\u6b21\u4f18\u5316",
    "advanced.retryDesc": "{0} \u00b7 {1} \u5b57",
    "advanced.regenerate": "\u91cd\u65b0\u751f\u6210\u4e0a\u6b21\u7ed3\u679c",
    "advanced.regenerateDesc": "{0} \u00b7 \u539f\u7a3f {1} \u5b57",
    "advanced.refresh": "\u5237\u65b0\u72b6\u6001",
    "advanced.refreshDesc": "\u4ece\u672c\u5730 Bridge \u91cd\u65b0\u8bfb\u53d6\u8bbe\u7f6e\u3001\u5386\u53f2\u4e0e\u64a4\u9500\u6808",
    "advanced.clearExtra": "\u6e05\u9664\u81ea\u5b9a\u4e49\u8981\u6c42",
    "advanced.clearExtraDesc": "\u6062\u590d\u9ed8\u8ba4\u4f18\u5316\u884c\u4e3a",

    "language.title": "\u754c\u9762\u8bed\u8a00 / Language",
    "language.zh": "\u4e2d\u6587",
    "language.en": "English",
    "language.saved": "\u5df2\u5207\u6362\u754c\u9762\u8bed\u8a00",
    "language.failed": "\u5207\u6362\u754c\u9762\u8bed\u8a00\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5",

    "history.title": "\u5386\u53f2\u8bb0\u5f55",
    "history.actionsTitle": "\u5386\u53f2\u64cd\u4f5c",
    "history.empty": "\u6682\u65e0\u5386\u53f2\u8bb0\u5f55",
    "history.noMatch": "\u6ca1\u6709\u5339\u914d\u201c{0}\u201d\u7684\u5386\u53f2\u8bb0\u5f55",
    "history.search": "\u641c\u7d22\u5386\u53f2\u2026",
    "history.searchDesc": "\u5f53\u524d\u7b5b\u9009\uff1a{0}",
    "history.searchHint": "\u6309\u5173\u952e\u5b57\u7b5b\u9009",
    "history.searchTitle": "\u641c\u7d22\u5386\u53f2\u8bb0\u5f55",
    "history.searchPlaceholder": "\u8f93\u5165\u5173\u952e\u5b57\uff0c\u7559\u7a7a\u663e\u793a\u5168\u90e8",
    "history.clear": "\u6e05\u7a7a\u5386\u53f2\u2026",
    "history.clearDesc": "\u5220\u9664\u5168\u90e8\u5386\u53f2\u8bb0\u5f55",
    "history.clearConfirm": "\u6e05\u7a7a\u5386\u53f2\u8bb0\u5f55\uff1f",
    "history.clearButton": "\u6e05\u7a7a",
    "history.cleared": "\u5386\u53f2\u5df2\u6e05\u7a7a",
    "history.clearFailed": "\u6e05\u7a7a\u5931\u8d25\uff1a{0}",
    "history.itemTitle": "{0} \u00b7 {1} \u00b7 {2}\u2192{3}\u5b57",
    "history.noPreview": "\u65e0\u539f\u7a3f\u9884\u89c8",
    "history.restored": "\u5df2\u6062\u590d\u5386\u53f2\u7ed3\u679c",
    "history.originalRestored": "\u5df2\u6062\u590d\u539f\u7a3f",
    "history.already": "\u8be5\u5386\u53f2\u7ed3\u679c\u5df2\u5728\u8f93\u5165\u6846\u4e2d",
    "history.originalAlready": "\u8be5\u539f\u7a3f\u5df2\u5728\u8f93\u5165\u6846\u4e2d",
    "history.actionTitle": "\u9009\u62e9\u64cd\u4f5c",
    "history.restoreOptimized": "\u6062\u590d\u4f18\u5316\u7ed3\u679c",
    "history.restoreOriginal": "\u6062\u590d\u539f\u7a3f",
    "history.copyOptimized": "\u590d\u5236\u4f18\u5316\u7ed3\u679c",
    "history.deleteEntry": "\u5220\u9664\u6b64\u6761",
    "history.deleteConfirm": "\u5220\u9664\u8fd9\u6761\u5386\u53f2\u8bb0\u5f55\uff1f",
    "history.deleteButton": "\u5220\u9664",
    "history.deleted": "\u5df2\u5220\u9664\u5386\u53f2\u8bb0\u5f55",
    "history.deleteFailed": "\u5220\u9664\u5931\u8d25\uff1a{0}",
    "history.copied": "\u5df2\u590d\u5236\u4f18\u5316\u7ed3\u679c",
    "history.copyFailed": "\u590d\u5236\u5931\u8d25\uff0c\u8bf7\u68c0\u67e5\u526a\u8d34\u677f\u6743\u9650",
    "history.exported": "\u5df2\u5bfc\u51fa {0} \u6761\u5386\u53f2\u8bb0\u5f55",
    "history.exportFailed": "\u5bfc\u51fa\u5386\u53f2\u5931\u8d25\uff0c\u8bf7\u68c0\u67e5\u526a\u8d34\u677f\u6743\u9650",
    "history.importTitle": "\u5bfc\u5165\u5386\u53f2\u8bb0\u5f55",
    "history.importPlaceholder": "\u7c98\u8d34\u5386\u53f2 JSON \u6570\u7ec4",
    "history.importEmpty": "\u5bfc\u5165\u5185\u5bb9\u4e3a\u7a7a",
    "history.importInvalid": "\u5386\u53f2 JSON \u65e0\u6548\uff0c\u9700\u8981\u6570\u7ec4",
    "history.imported": "\u5df2\u5bfc\u5165\uff0c\u5171 {0} \u6761\u5386\u53f2\u8bb0\u5f55",
    "history.importFailed": "\u5bfc\u5165\u5931\u8d25\uff1a{0}",
    "history.deleteLatestConfirm": "\u5220\u9664\u6700\u8fd1\u4e00\u6761\u5386\u53f2\u8bb0\u5f55\uff1f",
    "history.deletedLatest": "\u5df2\u5220\u9664\u6700\u8fd1\u4e00\u6761\u5386\u53f2\u8bb0\u5f55",

    "toast.emptyInput": "\u8f93\u5165\u6846\u4e3a\u7a7a\uff0c\u8bf7\u5148\u8f93\u5165\u8981\u4f18\u5316\u7684\u63d0\u793a\u8bcd",
    "toast.noSession": "\u627e\u4e0d\u5230\u5f53\u524d\u4f1a\u8bdd",
    "toast.optimizingSend": "\u6b63\u5728\u4f18\u5316\u5e76\u53d1\u9001\u2026",
    "toast.optimizing": "\u6b63\u5728\u4f18\u5316\u63d0\u793a\u8bcd\u2026",
    "toast.optimizedEmpty": "\u4f18\u5316\u7ed3\u679c\u4e3a\u7a7a",
    "toast.unchanged": "\u4f18\u5316\u7ed3\u679c\u4e0e\u539f\u7a3f\u76f8\u540c\uff0c\u672a\u4fee\u6539\u8349\u7a3f",
    "toast.sendCancelled": "\u5df2\u53d6\u6d88\u53d1\u9001",
    "toast.sessionSwitchedSend": "\u4f1a\u8bdd\u5df2\u5207\u6362\uff0c\u672a\u53d1\u9001\u4f18\u5316\u7ed3\u679c",
    "toast.sessionSwitchedWrite": "\u4f1a\u8bdd\u5df2\u5207\u6362\uff0c\u4f18\u5316\u7ed3\u679c\u672a\u5199\u5165",
    "toast.noComposer": "\u627e\u4e0d\u5230\u8f93\u5165\u6846",
    "toast.draftKept": "\u5df2\u4fdd\u7559\u5f53\u524d\u8349\u7a3f",
    "toast.originalKept": "\u5df2\u4fdd\u7559\u539f\u7a3f",
    "toast.sent": "\u5df2\u4f18\u5316\u5e76\u53d1\u9001\uff0c\u53ef\u64a4\u9500\u6062\u590d\u53d1\u9001\u524d\u8349\u7a3f",
    "toast.replaceDone": "\u4f18\u5316\u5b8c\u6210\uff1a{0} \u5b57 \u2192 {1} \u5b57{2}\uff0c\u53ef\u4f7f\u7528\u64a4\u9500\u56de\u9000",
    "toast.changedLines": "\uff0c\u53d8\u66f4 {0} \u884c",
    "toast.cancelled": "\u5df2\u53d6\u6d88\u4f18\u5316",
    "toast.timeout": "\u4f18\u5316\u8d85\u65f6\uff0c\u8bf7\u91cd\u8bd5",
    "toast.failed": "\u4f18\u5316\u5931\u8d25\uff1a{0}",
    "toast.extraSaved": "\u5df2\u4fdd\u5b58\u81ea\u5b9a\u4e49\u8981\u6c42",
    "toast.extraSaveFailed": "\u4fdd\u5b58\u81ea\u5b9a\u4e49\u8981\u6c42\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5",
    "toast.extraNone": "\u5f53\u524d\u6ca1\u6709\u81ea\u5b9a\u4e49\u8981\u6c42",
    "toast.extraCleared": "\u5df2\u6e05\u9664\u81ea\u5b9a\u4e49\u8981\u6c42",
    "toast.clearFailed": "\u6e05\u9664\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5",
    "toast.modeFailed": "\u5207\u6362\u6a21\u5f0f\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5",
    "toast.modeSwitched": "\u5df2\u5207\u6362\u5230{0}\u6a21\u5f0f",
    "toast.previewOn": "\u5df2\u5f00\u542f\u66ff\u6362\u524d\u9884\u89c8",
    "toast.previewOff": "\u5df2\u5173\u95ed\u66ff\u6362\u524d\u9884\u89c8",
    "toast.previewFailed": "\u5207\u6362\u9884\u89c8\u8bbe\u7f6e\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5",
    "toast.sendPreviewOn": "\u5df2\u5f00\u542f\u53d1\u9001\u524d\u9884\u89c8",
    "toast.sendPreviewOff": "\u5df2\u5173\u95ed\u53d1\u9001\u524d\u9884\u89c8",
    "toast.sendPreviewFailed": "\u5207\u6362\u53d1\u9001\u9884\u89c8\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5",
    "toast.refreshed": "\u72b6\u6001\u5df2\u5237\u65b0",
    "toast.refreshFailed": "\u65e0\u6cd5\u8fde\u63a5\u4f18\u5316\u670d\u52a1",
    "toast.undoNone": "\u6ca1\u6709\u53ef\u64a4\u9500\u7684\u4f18\u5316",
    "toast.undoCancelled": "\u5df2\u53d6\u6d88\u64a4\u9500",
    "toast.undoRemaining": "\u5df2\u64a4\u9500\u4e00\u6b65\uff0c\u8fd8\u53ef\u64a4\u9500 {0} \u6b65",
    "toast.undoDone": "\u5df2\u64a4\u9500\u5230\u4f18\u5316\u524d",

    "confirm.sendPreview": "\u53d1\u9001\u524d\u9884\u89c8\uff1a{0} \u5b57 \u2192 {1} \u5b57\uff0c\u786e\u8ba4\u53d1\u9001\uff1f",
    "confirm.send": "\u53d1\u9001",
    "confirm.cancelSend": "\u53d6\u6d88\u53d1\u9001",
    "confirm.overwrite": "\u4f18\u5316\u671f\u95f4\u8349\u7a3f\u5df2\u88ab\u4fee\u6539\uff0c\u662f\u5426\u7528\u4f18\u5316\u7ed3\u679c\u8986\u76d6\uff1f",
    "confirm.overwriteButton": "\u8986\u76d6\u8349\u7a3f",
    "confirm.keepDraftButton": "\u4fdd\u7559\u5f53\u524d\u8349\u7a3f",
    "confirm.replace": "\u4f18\u5316\u5b8c\u6210\uff1a{0} \u5b57 \u2192 {1} \u5b57\uff0c\u662f\u5426\u66ff\u6362\u8349\u7a3f\uff1f",
    "confirm.replaceButton": "\u66ff\u6362\u8349\u7a3f",
    "confirm.keepOriginalButton": "\u4fdd\u7559\u539f\u7a3f",
    "confirm.undoDraft": "\u5f53\u524d\u8349\u7a3f\u5df2\u88ab\u4fee\u6539\uff0c\u4ecd\u8981\u64a4\u9500\u5417\uff1f",
    "confirm.undoButton": "\u64a4\u9500",

    "extra.title": "\u81ea\u5b9a\u4e49\u4f18\u5316\u8981\u6c42",
    "extra.placeholder": "\u4f8b\u5982\uff1a\u4fdd\u7559\u6280\u672f\u672f\u8bed\uff0c\u8f93\u51fa\u4e2d\u6587",

    "diff.header": "\u539f\u7a3f {0} \u5b57 \u2192 \u4f18\u5316\u540e {1} \u5b57",
    "diff.tooLong": "\u5185\u5bb9\u8f83\u957f\uff0c\u5df2\u7701\u7565\u9010\u884c\u5dee\u5f02\u3002",
    "diff.summary": "\u65b0\u589e {0} \u884c\uff0c\u5220\u9664 {1} \u884c",
    "diff.omitted": "\u2026 \u53e6\u6709 {0} \u884c\u672a\u663e\u793a",

    "error.timeout": "\u4f18\u5316\u8d85\u65f6\uff0c\u8bf7\u91cd\u8bd5\u6216\u7f29\u77ed\u63d0\u793a\u8bcd",
    "error.noModel": "Prompt Optimizer \u5c1a\u672a\u542f\u7528\u6a21\u578b\uff0c\u8bf7\u5148\u5728\u684c\u9762\u7aef\u300c\u8bbe\u7f6e \u2192 \u6a21\u578b\u7ba1\u7406\u300d\u4e2d\u542f\u7528",
    "error.emptyResult": "\u4f18\u5316\u7ed3\u679c\u4e3a\u7a7a\uff0c\u8bf7\u68c0\u67e5\u6a21\u578b\u914d\u7f6e\u540e\u91cd\u8bd5",
    "error.unchanged": "\u4f18\u5316\u7ed3\u679c\u4e0e\u539f\u7a3f\u76f8\u540c\uff0c\u8bf7\u8c03\u6574\u6a21\u5f0f\u6216\u81ea\u5b9a\u4e49\u8981\u6c42\u540e\u91cd\u8bd5",
    "error.busy": "\u5df2\u6709\u4f18\u5316\u4efb\u52a1\u8fdb\u884c\u4e2d\uff0c\u8bf7\u7a0d\u5019\u6216\u70b9\u51fb\u53d6\u6d88\u4f18\u5316",
    "error.network": "\u65e0\u6cd5\u8fde\u63a5\u672c\u5730\u4f18\u5316\u670d\u52a1\uff0c\u8bf7\u91cd\u542f OpenCode \u684c\u9762\u7aef\u540e\u91cd\u8bd5",
    "error.cancelled": "\u4f18\u5316\u5df2\u53d6\u6d88",
    "error.unknown": "\u672a\u77e5\u9519\u8bef",
  },
  en: {
    "common.current": "Current",
    "common.on": "On",
    "common.off": "Off",
    "common.enabled": "Enabled",
    "common.disabled": "Disabled",
    "common.unset": "Not set",
    "common.set": "Set",

    "mode.concise": "Concise",
    "mode.balanced": "Balanced",
    "mode.detailed": "Detailed",
    "mode.hint.concise": "Compress redundancy",
    "mode.hint.balanced": "Recommended",
    "mode.hint.detailed": "Full structure",

    "pill.optimize": "Optimize prompt",
    "pill.optimizeShort": "Optimize",
    "pill.optimizeTitle": "Optimize prompt: rewrite the composer text with the current mode",
    "pill.busy": "Cancel \u00b7 {0}s",
    "pill.busyShort": "Cancel \u00b7 {0}s",
    "pill.busyTitle": "Optimizing prompt; click to cancel",
    "pill.features": "Features",
    "pill.featuresShort": "Features",
    "pill.featuresTitle": "Features",
    "pill.featuresLabel": "{0} \u00b7 {1}",
    "pill.featuresLabelShort": "{0} \u00b7 {1}",
    "pill.undo": "Undo",
    "pill.undoCount": "Undo\u00b7{0}",
    "pill.undoTitleCount": "Undo last optimization ({0} steps left)",
    "pill.undoTitleNone": "No optimization to undo",

    "row.concise": "Concise mode",
    "row.balanced": "Balanced mode",
    "row.detailed": "Detailed mode",
    "row.send": "Optimize & send",
    "row.sendDetail": "Use current mode",
    "row.extra": "Custom requirements\u2026",
    "row.preview": "Preview before replace",
    "row.history": "History\u2026",
    "row.advanced": "More settings\u2026",

    "advanced.title": "More settings",
    "advanced.extra": "Custom requirements\u2026",
    "advanced.preview": "Preview before replace",
    "advanced.sendPreview": "Preview before send",
    "advanced.language": "Language",
    "advanced.historyActions": "History actions\u2026",
    "advanced.historyActionsDesc": "Choose an entry to restore, copy, or delete",
    "advanced.exportHistory": "Export history\u2026",
    "advanced.exportHistoryDesc": "Copy all history as JSON",
    "advanced.importHistory": "Import history\u2026",
    "advanced.importHistoryDesc": "Paste JSON to merge and deduplicate",
    "advanced.deleteLatest": "Delete latest history entry\u2026",
    "advanced.deleteLatestDesc": "Delete the newest recorded entry",
    "advanced.retry": "Retry last optimization",
    "advanced.retryDesc": "{0} \u00b7 {1} chars",
    "advanced.regenerate": "Regenerate last result",
    "advanced.regenerateDesc": "{0} \u00b7 original {1} chars",
    "advanced.refresh": "Refresh state",
    "advanced.refreshDesc": "Reload settings, history, and undo stack from the local bridge",
    "advanced.clearExtra": "Clear custom requirements",
    "advanced.clearExtraDesc": "Restore default optimization behavior",

    "language.title": "Language",
    "language.zh": "\u4e2d\u6587",
    "language.en": "English",
    "language.saved": "UI language changed",
    "language.failed": "Failed to change UI language; please retry",

    "history.title": "History",
    "history.actionsTitle": "History actions",
    "history.empty": "No history yet",
    "history.noMatch": "No history matching \"{0}\"",
    "history.search": "Search history\u2026",
    "history.searchDesc": "Filter: {0}",
    "history.searchHint": "Filter by keyword",
    "history.searchTitle": "Search history",
    "history.searchPlaceholder": "Enter a keyword; leave empty to show all",
    "history.clear": "Clear history\u2026",
    "history.clearDesc": "Delete all history entries",
    "history.clearConfirm": "Clear all history?",
    "history.clearButton": "Clear",
    "history.cleared": "History cleared",
    "history.clearFailed": "Failed to clear history: {0}",
    "history.itemTitle": "{0} \u00b7 {1} \u00b7 {2}\u2192{3} chars",
    "history.noPreview": "No original preview",
    "history.restored": "Restored history result",
    "history.originalRestored": "Restored original",
    "history.already": "This history result is already in the composer",
    "history.originalAlready": "This original is already in the composer",
    "history.actionTitle": "Choose an action",
    "history.restoreOptimized": "Restore optimized result",
    "history.restoreOriginal": "Restore original",
    "history.copyOptimized": "Copy optimized result",
    "history.deleteEntry": "Delete this entry",
    "history.deleteConfirm": "Delete this history entry?",
    "history.deleteButton": "Delete",
    "history.deleted": "History entry deleted",
    "history.deleteFailed": "Delete failed: {0}",
    "history.copied": "Optimized result copied",
    "history.copyFailed": "Copy failed; check clipboard permission",
    "history.exported": "Exported {0} history entries",
    "history.exportFailed": "Failed to export history; check clipboard permission",
    "history.importTitle": "Import history",
    "history.importPlaceholder": "Paste a history JSON array",
    "history.importEmpty": "Import content is empty",
    "history.importInvalid": "Invalid history JSON; an array is required",
    "history.imported": "Imported; {0} history entries total",
    "history.importFailed": "Import failed: {0}",
    "history.deleteLatestConfirm": "Delete the latest history entry?",
    "history.deletedLatest": "Latest history entry deleted",

    "toast.emptyInput": "Composer is empty; enter a prompt first",
    "toast.noSession": "Current session not found",
    "toast.optimizingSend": "Optimizing and sending\u2026",
    "toast.optimizing": "Optimizing prompt\u2026",
    "toast.optimizedEmpty": "Optimization result is empty",
    "toast.unchanged": "Optimization is unchanged; draft not modified",
    "toast.sendCancelled": "Send cancelled",
    "toast.sessionSwitchedSend": "Session changed; optimized result was not sent",
    "toast.sessionSwitchedWrite": "Session changed; optimized result was not written",
    "toast.noComposer": "Composer not found",
    "toast.draftKept": "Kept the current draft",
    "toast.originalKept": "Kept the original draft",
    "toast.sent": "Optimized and sent; undo to restore the pre-send draft",
    "toast.replaceDone": "Optimization complete: {0} \u2192 {1} chars{2}; use undo to revert",
    "toast.changedLines": "; {0} lines changed",
    "toast.cancelled": "Optimization cancelled",
    "toast.timeout": "Optimization timed out; please retry",
    "toast.failed": "Optimization failed: {0}",
    "toast.extraSaved": "Custom requirements saved",
    "toast.extraSaveFailed": "Failed to save custom requirements; please retry",
    "toast.extraNone": "No custom requirements set",
    "toast.extraCleared": "Custom requirements cleared",
    "toast.clearFailed": "Failed to clear; please retry",
    "toast.modeFailed": "Failed to switch mode; please retry",
    "toast.modeSwitched": "Switched to {0} mode",
    "toast.previewOn": "Preview before replace enabled",
    "toast.previewOff": "Preview before replace disabled",
    "toast.previewFailed": "Failed to toggle preview; please retry",
    "toast.sendPreviewOn": "Preview before send enabled",
    "toast.sendPreviewOff": "Preview before send disabled",
    "toast.sendPreviewFailed": "Failed to toggle send preview; please retry",
    "toast.refreshed": "State refreshed",
    "toast.refreshFailed": "Cannot connect to the optimization service",
    "toast.undoNone": "No optimization to undo",
    "toast.undoCancelled": "Undo cancelled",
    "toast.undoRemaining": "Undid one step; {0} steps left",
    "toast.undoDone": "Undone to before optimization",

    "confirm.sendPreview": "Send preview: {0} \u2192 {1} chars. Send now?",
    "confirm.send": "Send",
    "confirm.cancelSend": "Cancel send",
    "confirm.overwrite": "The draft changed during optimization. Overwrite it with the optimized result?",
    "confirm.overwriteButton": "Overwrite draft",
    "confirm.keepDraftButton": "Keep current draft",
    "confirm.replace": "Optimization complete: {0} \u2192 {1} chars. Replace the draft?",
    "confirm.replaceButton": "Replace draft",
    "confirm.keepOriginalButton": "Keep original",
    "confirm.undoDraft": "The draft has changed. Undo anyway?",
    "confirm.undoButton": "Undo",

    "extra.title": "Custom optimization requirements",
    "extra.placeholder": "Example: keep technical terms, output in Chinese",

    "diff.header": "Original {0} chars \u2192 optimized {1} chars",
    "diff.tooLong": "Content is long; line-by-line diff omitted.",
    "diff.summary": "Added {0} lines, removed {1} lines",
    "diff.omitted": "\u2026 {0} more lines omitted",

    "error.timeout": "Optimization timed out; retry or shorten the prompt",
    "error.noModel": "No Prompt Optimizer model is enabled. Enable one in Desktop Settings \u2192 Model management.",
    "error.emptyResult": "Optimization result is empty; check the model configuration and retry",
    "error.unchanged": "Optimization is unchanged; adjust the mode or custom requirements and retry",
    "error.busy": "An optimization is already running; wait or cancel it",
    "error.network": "Cannot connect to the local optimization service. Restart OpenCode Desktop and retry.",
    "error.cancelled": "Optimization cancelled",
    "error.unknown": "Unknown error",
  },
};

function fallbackMessage(key) {
  return MESSAGES.zh[key] || key;
}

function fill(template, ...args) {
  let text = String(template);
  for (let i = 0; i < args.length; i += 1) {
    text = text.split(`{${i}}`).join(String(args[i]));
  }
  return text;
}

function clean(text) {
  return String(text || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

function firstLine(text) {
  const line = String(text || "").split(/\r?\n/).find((item) => item.trim());
  return (line || "").trim();
}

function formatTime(at) {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hour}:${minute}`;
}

function friendlyError(err, tr = fallbackMessage) {
  const raw = String((err && err.message) || err || "").trim();
  if (/abort|timeout|\u8d85\u65f6/i.test(raw)) return tr("error.timeout");
  if (/No enabled model/i.test(raw)) return tr("error.noModel");
  if (/empty result/i.test(raw)) return tr("error.emptyResult");
  if (/unchanged/i.test(raw)) return tr("error.unchanged");
  if (/409|\u5df2\u6709\u4f18\u5316\u4efb\u52a1|\u8fdb\u884c\u4e2d/i.test(raw)) return tr("error.busy");
  if (/fetch|network|Failed to fetch|ECONNREFUSED/i.test(raw)) return tr("error.network");
  if (/\u4f18\u5316\u5df2\u53d6\u6d88/.test(raw)) return tr("error.cancelled");
  return raw || tr("error.unknown");
}

function buildDiff(before, after, tr = fallbackMessage) {
  const a = String(before || "").split(/\r?\n/);
  const b = String(after || "").split(/\r?\n/);
  const header = fill(tr("diff.header"), String(before || "").length, String(after || "").length);

  if (a.length * b.length > 90000) {
    return {
      description: `${header}\n${tr("diff.tooLong")}`,
      added: 0,
      removed: 0,
      changed: 0,
    };
  }

  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const lines = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      lines.push("  " + a[i]);
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
      lines.push("+ " + b[j]);
      added++;
      j++;
    } else {
      lines.push("- " + a[i]);
      removed++;
      i++;
    }
  }

  const shown = [];
  let chars = 0;
  let omitted = 0;
  for (const line of lines) {
    if (shown.length >= 30 || chars + line.length + 1 > 2200) {
      omitted++;
      continue;
    }
    shown.push(line);
    chars += line.length + 1;
  }
  if (omitted) shown.push(fill(tr("diff.omitted"), omitted));

  return {
    description: `${header}\n${fill(tr("diff.summary"), added, removed)}\n${shown.join("\n")}`,
    added,
    removed,
    changed: added + removed,
  };
}

function trimUndo(list) {
  const grouped = new Map();
  for (const entry of Array.isArray(list) ? list : []) {
    if (!entry || typeof entry.original !== "string" || typeof entry.optimized !== "string") continue;
    const key = entry.sessionID || "";
    const rows = grouped.get(key) || [];
    rows.push(entry);
    grouped.set(key, rows);
  }
  const kept = [];
  for (const rows of grouped.values()) kept.push(...rows.slice(-MAX_UNDO));
  kept.sort((a, b) => (a.at || 0) - (b.at || 0));
  return kept.slice(-50);
}

function scopedUndo(list, sessionID) {
  return (Array.isArray(list) ? list : []).filter(
    (entry) => (entry.sessionID || "") === sessionID
  );
}

function compactUI() {
  return typeof window !== "undefined" && window.innerWidth < 1100;
}

module.exports = Plugin.define({
  setup(ctx) {
    const [busy, setBusy] = createSignal(false);
    const [history, setHistory] = createSignal([]);
    const [extra, setExtra] = createSignal("");
    const [quality, setQuality] = createSignal("balanced");
    const [undoStack, setUndoStack] = createSignal([]);
    const [preview, setPreview] = createSignal(true);
    const [sendPreview, setSendPreview] = createSignal(true);
    const [lang, setLang] = createSignal("zh");
    const [lastAttempt, setLastAttempt] = createSignal(null);
    const [lastSuccess, setLastSuccess] = createSignal(null);
    const [elapsed, setElapsed] = createSignal(0);

    let activeController = null;
    let cancelRequested = false;
    let elapsedTimer = null;

    function t(key) {
      const table = MESSAGES[lang()] || MESSAGES.zh;
      return table[key] ?? MESSAGES.zh[key] ?? key;
    }

    function tf(key, ...args) {
      return fill(t(key), ...args);
    }

    function modeLabel(mode) {
      const key = `mode.${mode}`;
      const value = t(key);
      return value === key ? t("mode.balanced") : value;
    }

    function toast(variant, title, persistent) {
      try {
        return ctx.toast.show({ variant, title, ...(persistent ? { persistent: true } : {}) });
      } catch {
        return { dismiss() {} };
      }
    }

    function composer() {
      return ctx.screen.current()?.composer;
    }

    function sessionID() {
      try {
        return String(ctx.sessions.current()?.id || "");
      } catch {
        return "";
      }
    }

    function applyState(state) {
      if (!state || typeof state !== "object") return;
      if (Array.isArray(state.history)) setHistory(state.history);
      if (typeof state.extra === "string") setExtra(state.extra);
      if (typeof state.quality === "string") setQuality(state.quality);
      if (Array.isArray(state.undo)) setUndoStack(state.undo);
      if (typeof state.preview === "boolean") setPreview(state.preview);
      if (typeof state.sendPreview === "boolean") setSendPreview(state.sendPreview);
      if (state.lang === "zh" || state.lang === "en") setLang(state.lang);
    }

    async function getState(retries = 4) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await poFetch(`${API}/state`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        applyState(await res.json());
        return true;
      } catch {
        if (retries > 0) {
          setTimeout(() => { void getState(retries - 1); }, 1200);
        }
        return false;
      } finally {
        clearTimeout(timer);
      }
    }
    void getState();
    if (globalThis.__poPillPoll) clearInterval(globalThis.__poPillPoll);
    globalThis.__poPillPoll = setInterval(() => {
      if (document.hidden) return;
      if (!busy()) void getState(0);
    }, 15000);
    if (globalThis.__poPillVisible) document.removeEventListener("visibilitychange", globalThis.__poPillVisible);
    globalThis.__poPillVisible = () => {
      if (!document.hidden) void getState(0);
    };
    document.addEventListener("visibilitychange", globalThis.__poPillVisible);

    async function saveSettings(nextExtra, nextQuality, nextPreview) {
      try {
        const res = await poFetch(`${API}/settings`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            extra: nextExtra,
            quality: nextQuality,
            preview: nextPreview,
            sendPreview: sendPreview(),
            lang: lang(),
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        applyState(await res.json());
        return true;
      } catch {
        return false;
      }
    }

    async function pushUndo(entry, sid) {
      const full = {
        original: entry.original,
        optimized: entry.optimized,
        at: entry.at || Date.now(),
        sessionID: sid,
      };
      setUndoStack((prev) => trimUndo([...prev, full]));
      try {
        const res = await poFetch(`${API}/undo/push`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(full),
        });
        if (!res.ok) return false;
        const data = await res.json();
        if (Array.isArray(data.undo)) setUndoStack(data.undo);
        return true;
      } catch {
        return false;
      }
    }

    async function popUndo(sid) {
      try {
        const res = await poFetch(`${API}/undo/pop`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionID: sid }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data.undo)) setUndoStack(data.undo);
        return data.entry || null;
      } catch {
        const stack = scopedUndo(undoStack(), sid);
        if (!stack.length) return null;
        const entry = stack[stack.length - 1];
        setUndoStack((prev) => prev.filter((item) => item !== entry));
        return entry;
      }
    }

    function rememberHistory(original, optimized, mode, at) {
      setHistory((prev) => [
        {
          at: at || Date.now(),
          quality: mode,
          extra: extra(),
          original,
          optimized,
          sessionID: sessionID(),
        },
        ...prev,
      ].slice(0, MAX_HISTORY));
    }

    function startBusyClock() {
      const started = Date.now();
      setElapsed(0);
      if (elapsedTimer) clearInterval(elapsedTimer);
      elapsedTimer = setInterval(() => {
        setElapsed(Math.floor((Date.now() - started) / 1000));
      }, 1000);
    }

    function stopBusyClock() {
      if (elapsedTimer) {
        clearInterval(elapsedTimer);
        elapsedTimer = null;
      }
      setElapsed(0);
    }

    async function cancelOptimize() {
      if (!busy()) return;
      cancelRequested = true;
      try { activeController?.abort(); } catch {}
      try {
        await poFetch(`${API}/optimize/cancel`, { method: "POST" });
      } catch {
        // The request abort already cancels the local view.
      }
    }

    async function writeClipboard(text) {
      const value = String(text);
      try {
        const clipboard = globalThis.navigator?.clipboard;
        if (clipboard && typeof clipboard.writeText === "function") {
          await clipboard.writeText(value);
          return true;
        }
      } catch {
        // Fall back to execCommand below.
      }
      try {
        if (typeof document === "undefined" || !document.body) return false;
        const area = document.createElement("textarea");
        area.value = value;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.top = "-1000px";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return Boolean(ok);
      } catch {
        return false;
      }
    }

    function historyTitle(item) {
      return tf(
        "history.itemTitle",
        formatTime(item.at),
        modeLabel(item.quality),
        String(item.original || "").length,
        String(item.optimized || "").length
      );
    }

    async function restoreHistoryOptimized(item) {
      const target = composer();
      if (!target) {
        toast("error", t("toast.noComposer"));
        return;
      }
      const sid = sessionID();
      const current = clean(target.text());
      const optimized = clean(item.optimized);
      if (current === optimized) {
        toast("default", t("history.already"));
        target.focus();
        return;
      }
      await pushUndo({ original: current, optimized, at: Date.now() }, sid);
      target.setText(item.optimized || "");
      target.focus();
      toast("success", t("history.restored"));
    }

    async function restoreHistoryOriginal(item) {
      const target = composer();
      if (!target) {
        toast("error", t("toast.noComposer"));
        return;
      }
      const sid = sessionID();
      const current = clean(target.text());
      const original = clean(item.original);
      if (current === original) {
        toast("default", t("history.originalAlready"));
        target.focus();
        return;
      }
      await pushUndo({ original: current, optimized: original, at: Date.now() }, sid);
      target.setText(item.original || "");
      target.focus();
      toast("success", t("history.originalRestored"));
    }

    async function copyHistoryOptimized(item) {
      const ok = await writeClipboard(item.optimized || "");
      toast(ok ? "success" : "error", ok ? t("history.copied") : t("history.copyFailed"));
    }

    async function deleteHistoryEntry(item, latest) {
      if (!item) {
        toast("default", t("history.empty"));
        return;
      }
      let confirmed;
      try {
        confirmed = await ctx.dialogs.confirm({
          title: latest ? t("history.deleteLatestConfirm") : t("history.deleteConfirm"),
          description: historyTitle(item),
          confirm: t("history.deleteButton"),
          danger: true,
        });
      } catch {
        return;
      }
      if (!confirmed) return;
      try {
        const res = await poFetch(`${API}/history/delete`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ at: item.at }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data.history)) setHistory(data.history);
        else await getState(0);
        toast("success", latest ? t("history.deletedLatest") : t("history.deleted"));
      } catch (err) {
        toast("error", tf("history.deleteFailed", friendlyError(err, t)));
      }
    }

    async function exportHistory() {
      const items = history();
      if (!items.length) {
        toast("default", t("history.empty"));
        return;
      }
      const ok = await writeClipboard(JSON.stringify(items));
      if (!ok) {
        toast("error", t("history.exportFailed"));
        return;
      }
      toast("success", tf("history.exported", items.length));
    }

    async function importHistory() {
      let value;
      try {
        value = await ctx.dialogs.prompt({
          title: t("history.importTitle"),
          placeholder: t("history.importPlaceholder"),
        });
      } catch {
        return;
      }
      if (value === undefined) return;
      const raw = String(value).trim();
      if (!raw) {
        toast("error", t("history.importEmpty"));
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        toast("error", t("history.importInvalid"));
        return;
      }
      if (!Array.isArray(parsed)) {
        toast("error", t("history.importInvalid"));
        return;
      }
      try {
        const res = await poFetch(`${API}/history/import`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ items: parsed }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data.history)) setHistory(data.history);
        else await getState(0);
        toast("success", tf("history.imported", history().length));
      } catch (err) {
        toast("error", tf("history.importFailed", friendlyError(err, t)));
      }
    }

    async function deleteLatestHistory() {
      const latest = [...history()].sort((a, b) => (b.at || 0) - (a.at || 0))[0];
      if (!latest) {
        toast("default", t("history.empty"));
        return;
      }
      await deleteHistoryEntry(latest, true);
    }

    async function openHistoryActions() {
      await getState(0);
      const items = history();
      if (!items.length) {
        toast("default", t("history.empty"));
        return;
      }

      const options = items.map((item) => ({
        title: historyTitle(item),
        description: firstLine(item.original) || t("history.noPreview"),
        value: String(item.at),
      }));

      let chosen;
      try {
        chosen = await ctx.dialogs.select({ title: t("history.actionsTitle"), options });
      } catch {
        return;
      }
      if (chosen === undefined) return;
      const item = items.find((entry) => String(entry.at) === String(chosen));
      if (!item) return;

      let action;
      try {
        action = await ctx.dialogs.select({
          title: t("history.actionTitle"),
          options: [
            { title: t("history.restoreOptimized"), value: "restore-optimized" },
            { title: t("history.restoreOriginal"), value: "restore-original" },
            { title: t("history.copyOptimized"), value: "copy-optimized" },
            { title: t("history.deleteEntry"), value: "delete-entry" },
          ],
        });
      } catch {
        return;
      }
      if (action === undefined) return;
      if (action === "restore-optimized") { await restoreHistoryOptimized(item); return; }
      if (action === "restore-original") { await restoreHistoryOriginal(item); return; }
      if (action === "copy-optimized") { await copyHistoryOptimized(item); return; }
      if (action === "delete-entry") { await deleteHistoryEntry(item, false); }
    }

    async function runOptimize(mode, send, overrideText) {
      if (busy()) return;

      const target = composer();
      const text = clean(overrideText || target?.text());
      if (!text) {
        toast("error", t("toast.emptyInput"));
        return;
      }

      const sid = sessionID();
      const session = ctx.sessions.current();
      if (send && !session) {
        toast("error", t("toast.noSession"));
        return;
      }

      setBusy(true);
      cancelRequested = false;
      startBusyClock();
      const pending = toast("loading", send ? t("toast.optimizingSend") : t("toast.optimizing"), true);
      const controller = new AbortController();
      activeController = controller;
      const timer = setTimeout(() => controller.abort(), OPTIMIZE_TIMEOUT_MS);
      try {
        const res = await poFetch(`${API}/optimize`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, quality: mode, extra: extra(), sessionID: sid }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const optimized = clean(data.optimized);
        if (!optimized) throw new Error(t("toast.optimizedEmpty"));

        if (optimized === text) {
          toast("default", t("toast.unchanged"));
          return;
        }

        if (send) {
          if (sessionID() !== sid) throw new Error(t("toast.sessionSwitchedSend"));
          const liveSession = ctx.sessions.current();
          if (!liveSession || liveSession.id !== sid) {
            throw new Error(t("toast.sessionSwitchedSend"));
          }
          if (sendPreview()) {
            const diff = buildDiff(text, optimized, t);
            let confirmed = false;
            try {
              confirmed = await ctx.dialogs.confirm({
                title: tf("confirm.sendPreview", text.length, optimized.length),
                description: diff.description,
                confirm: t("confirm.send"),
                cancel: t("confirm.cancelSend"),
              });
            } catch {
              confirmed = false;
            }
            if (!confirmed) {
              toast("default", t("toast.sendCancelled"));
              return;
            }
          }
          await liveSession.server.client.session.prompt({ sessionID: liveSession.id, text: optimized });
          await pushUndo({ original: text, optimized, at: Date.now() }, sid);
          rememberHistory(text, optimized, mode, data.at);
          setLastSuccess({ text, mode, at: Date.now() });
          setLastAttempt(null);
          const live = composer();
          if (live && clean(live.text()) === text) {
            live.setText("");
            live.focus();
          }
          toast("success", t("toast.sent"));
        } else {
          if (sessionID() !== sid) throw new Error(t("toast.sessionSwitchedWrite"));
          const live = composer();
          if (!live) throw new Error(t("toast.noComposer"));

          const current = clean(live.text());
          let undoOriginal = text;
          if (current !== text) {
            let overwrite = false;
            try {
              overwrite = await ctx.dialogs.confirm({
                title: t("confirm.overwrite"),
                confirm: t("confirm.overwriteButton"),
                cancel: t("confirm.keepDraftButton"),
              });
            } catch {
              overwrite = false;
            }
            if (!overwrite) {
              toast("default", t("toast.draftKept"));
              return;
            }
            undoOriginal = current;
          }

          const diff = buildDiff(text, optimized, t);
          if (preview()) {
            let confirmed = false;
            try {
              confirmed = await ctx.dialogs.confirm({
                title: tf("confirm.replace", text.length, optimized.length),
                description: diff.description,
                confirm: t("confirm.replaceButton"),
                cancel: t("confirm.keepOriginalButton"),
              });
            } catch {
              confirmed = false;
            }
            if (!confirmed) {
              toast("default", t("toast.originalKept"));
              return;
            }
          }

          await pushUndo({ original: undoOriginal, optimized, at: Date.now() }, sid);
          rememberHistory(text, optimized, mode, data.at);
          setLastSuccess({ text, mode, at: Date.now() });
          setLastAttempt(null);
          live.setText(optimized);
          live.focus();
          const changeText = diff.changed ? tf("toast.changedLines", diff.changed) : "";
          toast("success", tf("toast.replaceDone", text.length, optimized.length, changeText));
        }
      } catch (err) {
        if (!cancelRequested && !(err && err.name === "AbortError")) {
          setLastAttempt({ text, mode, send, at: Date.now() });
        }
        if (cancelRequested) {
          toast("default", t("toast.cancelled"));
        } else if (err && err.name === "AbortError") {
          toast("error", t("toast.timeout"));
        } else {
          toast("error", tf("toast.failed", friendlyError(err, t)));
        }
      } finally {
        clearTimeout(timer);
        if (activeController === controller) activeController = null;
        stopBusyClock();
        try { pending.dismiss(); } catch {}
        setBusy(false);
      }
    }

    async function editExtra() {
      const previous = extra();
      let value;
      try {
        value = await ctx.dialogs.prompt({
          title: t("extra.title"),
          value: previous,
          placeholder: t("extra.placeholder"),
        });
      } catch {
        return;
      }
      if (value === undefined) return;
      const next = String(value).trim();
      if (!next) {
        await clearExtra();
        return;
      }
      setExtra(next);
      const saved = await saveSettings(next, quality(), preview());
      if (!saved) {
        setExtra(previous);
        toast("error", t("toast.extraSaveFailed"));
        return;
      }
      toast("success", t("toast.extraSaved"));
    }

    async function clearExtra() {
      const previous = extra();
      if (!previous) {
        toast("default", t("toast.extraNone"));
        return;
      }
      setExtra("");
      const saved = await saveSettings("", quality(), preview());
      if (!saved) {
        setExtra(previous);
        toast("error", t("toast.clearFailed"));
        return;
      }
      toast("success", t("toast.extraCleared"));
    }

    async function showHistory(query) {
      await getState(0);
      const allItems = history();
      if (!allItems.length) {
        toast("default", t("history.empty"));
        return;
      }

      const keyword = String(query || "").trim();
      const q = keyword.toLowerCase();
      const items = q
        ? allItems.filter((item) => {
            const haystack = [
              item.original,
              item.optimized,
              item.quality,
              new Date(item.at).toLocaleString(),
            ].join("\n").toLowerCase();
            return haystack.includes(q);
          })
        : allItems;
      if (!items.length) {
        toast("default", tf("history.noMatch", keyword));
        return;
      }

      const options = items.map((item, index) => ({
        title: historyTitle(item),
        description: firstLine(item.original) || t("history.noPreview"),
        value: index,
      }));
      options.unshift({
        title: t("history.search"),
        description: keyword ? tf("history.searchDesc", keyword) : t("history.searchHint"),
        value: "__search__",
      });
      options.push({
        title: t("history.clear"),
        description: t("history.clearDesc"),
        value: "__clear__",
      });

      let chosen;
      try {
        chosen = await ctx.dialogs.select({ title: t("history.title"), options });
      } catch {
        return;
      }
      if (chosen === undefined) return;
      if (chosen === "__search__") {
        let next;
        try {
          next = await ctx.dialogs.prompt({
            title: t("history.searchTitle"),
            placeholder: t("history.searchPlaceholder"),
            value: keyword,
          });
        } catch {
          return;
        }
        if (next === undefined) return;
        await showHistory(next);
        return;
      }
      if (chosen === "__clear__") {
        await clearHistory();
        return;
      }

      const index = Number(chosen);
      if (!Number.isInteger(index) || index < 0 || index >= items.length) return;
      await restoreHistoryOptimized(items[index]);
    }

    async function clearHistory() {
      let confirmed;
      try {
        confirmed = await ctx.dialogs.confirm({
          title: t("history.clearConfirm"),
          confirm: t("history.clearButton"),
          danger: true,
        });
      } catch {
        return;
      }
      if (!confirmed) return;
      try {
        const res = await poFetch(`${API}/history/clear`, { method: "POST" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const state = await res.json();
        setHistory(Array.isArray(state.history) ? state.history : []);
        toast("success", t("history.cleared"));
      } catch (err) {
        toast("error", tf("history.clearFailed", friendlyError(err, t)));
      }
    }

    async function undo() {
      const sid = sessionID();
      await getState(0);
      const stack = scopedUndo(undoStack(), sid);
      if (!stack.length) {
        toast("default", t("toast.undoNone"));
        return;
      }
      const entry = stack[stack.length - 1];
      const target = composer();
      if (!target) {
        toast("error", t("toast.noComposer"));
        return;
      }

      const current = clean(target.text());
      const optimized = clean(entry.optimized);
      if (current && optimized && current !== optimized) {
        let confirmed;
        try {
          confirmed = await ctx.dialogs.confirm({
            title: t("confirm.undoDraft"),
            confirm: t("confirm.undoButton"),
          });
        } catch {
          return;
        }
        if (!confirmed) {
          toast("default", t("toast.undoCancelled"));
          return;
        }
      }

      const popped = await popUndo(sid);
      if (!popped) {
        toast("default", t("toast.undoNone"));
        return;
      }
      target.setText(popped.original || "");
      target.focus();
      const remaining = scopedUndo(undoStack(), sid).length;
      toast(
        "success",
        remaining ? tf("toast.undoRemaining", remaining) : t("toast.undoDone")
      );
    }

    async function setMode(mode) {
      const previous = quality();
      setQuality(mode);
      const saved = await saveSettings(extra(), mode, preview());
      if (!saved) {
        setQuality(previous);
        toast("error", t("toast.modeFailed"));
        return;
      }
      toast("default", tf("toast.modeSwitched", modeLabel(mode)));
    }

    async function togglePreview() {
      const previous = preview();
      const next = !previous;
      setPreview(next);
      const saved = await saveSettings(extra(), quality(), next);
      if (!saved) {
        setPreview(previous);
        toast("error", t("toast.previewFailed"));
        return;
      }
      toast("default", next ? t("toast.previewOn") : t("toast.previewOff"));
    }

    async function toggleSendPreview() {
      const previous = sendPreview();
      const next = !previous;
      setSendPreview(next);
      const saved = await saveSettings(extra(), quality(), preview());
      if (!saved) {
        setSendPreview(previous);
        toast("error", t("toast.sendPreviewFailed"));
        return;
      }
      toast("default", next ? t("toast.sendPreviewOn") : t("toast.sendPreviewOff"));
    }

    async function chooseLanguage() {
      let chosen;
      try {
        chosen = await ctx.dialogs.select({
          title: t("language.title"),
          options: [
            {
              title: t("language.zh"),
              description: lang() === "zh" ? t("common.current") : "",
              value: "zh",
            },
            {
              title: t("language.en"),
              description: lang() === "en" ? t("common.current") : "",
              value: "en",
            },
          ],
        });
      } catch {
        return;
      }
      if (chosen !== "zh" && chosen !== "en") return;
      if (chosen === lang()) return;
      const previous = lang();
      setLang(chosen);
      const saved = await saveSettings(extra(), quality(), preview());
      if (!saved) {
        setLang(previous);
        toast("error", t("language.failed"));
        return;
      }
      toast("success", t("language.saved"));
    }

    async function refreshState() {
      const ok = await getState(0);
      toast(ok ? "success" : "error", ok ? t("toast.refreshed") : t("toast.refreshFailed"));
    }

    async function openAdvanced() {
      const options = [
        {
          title: t("advanced.extra"),
          description: extra() ? firstLine(extra()).slice(0, 60) : t("common.unset"),
          value: "extra",
        },
        {
          title: t("advanced.preview"),
          description: preview() ? t("common.on") : t("common.off"),
          value: "preview",
        },
        {
          title: t("advanced.sendPreview"),
          description: sendPreview() ? t("common.on") : t("common.off"),
          value: "send-preview",
        },
        {
          title: t("advanced.language"),
          description: lang() === "zh" ? t("language.zh") : t("language.en"),
          value: "language",
        },
      ];

      if (history().length > 0) {
        options.push(
          {
            title: t("advanced.historyActions"),
            description: t("advanced.historyActionsDesc"),
            value: "history-actions",
          },
          {
            title: t("advanced.exportHistory"),
            description: t("advanced.exportHistoryDesc"),
            value: "export-history",
          },
          {
            title: t("advanced.importHistory"),
            description: t("advanced.importHistoryDesc"),
            value: "import-history",
          },
          {
            title: t("advanced.deleteLatest"),
            description: t("advanced.deleteLatestDesc"),
            value: "delete-latest",
          }
        );
      }

      if (lastAttempt()) {
        options.push({
          title: t("advanced.retry"),
          description: tf("advanced.retryDesc", modeLabel(lastAttempt().mode), lastAttempt().text.length),
          value: "retry",
        });
      }
      if (lastSuccess()) {
        options.push({
          title: t("advanced.regenerate"),
          description: tf("advanced.regenerateDesc", modeLabel(lastSuccess().mode), lastSuccess().text.length),
          value: "regenerate",
        });
      }

      options.push({
        title: t("advanced.refresh"),
        description: t("advanced.refreshDesc"),
        value: "refresh",
      });
      if (extra()) {
        options.push({
          title: t("advanced.clearExtra"),
          description: t("advanced.clearExtraDesc"),
          value: "clear-extra",
        });
      }

      let chosen;
      try {
        chosen = await ctx.dialogs.select({ title: t("advanced.title"), options });
      } catch {
        return;
      }
      if (chosen === undefined) return;
      if (chosen === "extra") { await editExtra(); return; }
      if (chosen === "preview") { await togglePreview(); return; }
      if (chosen === "send-preview") { await toggleSendPreview(); return; }
      if (chosen === "language") { await chooseLanguage(); return; }
      if (chosen === "history-actions") { await openHistoryActions(); return; }
      if (chosen === "export-history") { await exportHistory(); return; }
      if (chosen === "import-history") { await importHistory(); return; }
      if (chosen === "delete-latest") { await deleteLatestHistory(); return; }
      if (chosen === "retry") {
        const item = lastAttempt();
        if (item) await runOptimize(item.mode, item.send, item.text);
        return;
      }
      if (chosen === "regenerate") {
        const item = lastSuccess();
        if (item) await runOptimize(item.mode, false, item.text);
        return;
      }
      if (chosen === "refresh") { await refreshState(); return; }
      if (chosen === "clear-extra") { await clearExtra(); }
    }

    ctx.add(ComposerPill, {
      id: "prompt-optimize",
      order: 100,
      show() {
        if (busy()) {
          return {
            label: compactUI() ? tf("pill.busyShort", elapsed()) : tf("pill.busy", elapsed()),
            icon: "status",
            tone: "warning",
            title: t("pill.busyTitle"),
            run: () => { void cancelOptimize(); },
          };
        }
        return {
          label: compactUI() ? t("pill.optimizeShort") : t("pill.optimize"),
          icon: "status",
          title: t("pill.optimizeTitle"),
          run: () => { void runOptimize(quality(), false); },
        };
      },
    });

    ctx.add(ComposerPill, {
      id: "prompt-features",
      order: 102,
      show() {
        if (busy()) return undefined;

        const q = quality();
        const rows = [
          {
            id: "concise",
            label: t("row.concise"),
            detail: q === "concise" ? t("common.current") : t("mode.hint.concise"),
            run: () => { void setMode("concise"); },
          },
          {
            id: "balanced",
            label: t("row.balanced"),
            detail: q === "balanced" ? t("common.current") : t("mode.hint.balanced"),
            run: () => { void setMode("balanced"); },
          },
          {
            id: "detailed",
            label: t("row.detailed"),
            detail: q === "detailed" ? t("common.current") : t("mode.hint.detailed"),
            run: () => { void setMode("detailed"); },
          },
          {
            id: "send",
            label: t("row.send"),
            detail: t("row.sendDetail"),
            run: () => { void runOptimize(quality(), true); },
          },
          {
            id: "extra",
            label: t("row.extra"),
            detail: extra() ? t("common.set") : t("common.unset"),
            run: () => { void editExtra(); },
          },
        ];

        rows.push(
          {
            id: "preview",
            label: t("row.preview"),
            detail: preview() ? t("common.on") : t("common.off"),
            run: () => { void togglePreview(); },
          },
          {
            id: "history",
            label: t("row.history"),
            detail: String(history().length),
            run: () => { void showHistory(); },
          },
          {
            id: "advanced",
            label: t("row.advanced"),
            run: () => { void openAdvanced(); },
          }
        );

        return {
          label: tf(
            compactUI() ? "pill.featuresLabelShort" : "pill.featuresLabel",
            compactUI() ? t("pill.featuresShort") : t("pill.features"),
            modeLabel(q)
          ),
          title: t("pill.featuresTitle"),
          rows,
        };
      },
    });

    ctx.add(ComposerPill, {
      id: "prompt-undo",
      order: 101,
      show() {
        if (busy()) return undefined;
        const count = scopedUndo(undoStack(), sessionID()).length;
        return {
          label: count ? tf("pill.undoCount", count) : t("pill.undo"),
          title: count ? tf("pill.undoTitleCount", count) : t("pill.undoTitleNone"),
          run: () => { void undo(); },
        };
      },
    });
  },
});
