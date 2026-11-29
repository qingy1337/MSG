function formatSpeedrunTime(elapsedMs) {
  const hundredths = Math.floor(Math.max(0, elapsedMs) / 10);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = Math.floor(hundredths / 100) % 60;
  const pad = value => String(value).padStart(2, '0');
  return `${pad(minutes)}:${pad(seconds)}.${pad(hundredths % 100)}`;
}
