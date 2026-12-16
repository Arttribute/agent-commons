export async function localDescription(
  pc: RTCPeerConnection,
  desc: RTCSessionDescriptionInit,
) {
  await pc.setLocalDescription(desc);
  if (pc.iceGatheringState !== "complete")
    await new Promise<void>((resolve) => {
      function done() {
        window.clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      }
      function check() {
        if (pc.iceGatheringState === "complete") done();
      }
      const timer = window.setTimeout(done, 5500);
      pc.addEventListener("icegatheringstatechange", check);
      check();
    });
  const sdp = pc.localDescription?.sdp;
  if (!sdp) throw Error("Could not prepare a live connection.");
  return sdp;
}
