if(new URLSearchParams(location.search).has('rig')) void import('./rig.tsx');
else {
  // @ts-ignore Episode controls run in the webview.
  void import('./studio.js');
}
export {};