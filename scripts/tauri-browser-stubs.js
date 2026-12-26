export async function getCurrent() {
  return [];
}

export async function onOpenUrl() {
  return () => {};
}

export async function openUrl() {
  throw new Error('External URLs can be opened only by the OnStream Android app.');
}
