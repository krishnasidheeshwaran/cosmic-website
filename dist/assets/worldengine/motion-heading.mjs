// Render-only motion direction from past/current RF-derived measured positions.
// Never writes orientation or velocity into the inference/world-state contract.
export function motionHeadings(frames) {
  const tracks = new Map();
  return frames.map(frame => {
    const headings = new Map(), time = frame.time_s;
    for (const row of frame.objects) {
      const key = `${row.class}:${row.id}`;
      let track = tracks.get(key);
      if (!track || time-track.seen > 1.5) track = {points: [], angle: null};
      track.seen = time;
      if (row.measured && Array.isArray(row.position_m) && row.position_m.slice(0,2).every(Number.isFinite)) {
        track.points = track.points.filter(p => time-p.time <= 1.000001);
        const first = track.points[0];
        if (first) {
          const dx=row.position_m[0]-first.x, dy=row.position_m[1]-first.y;
          const distance=Math.hypot(dx,dy), elapsed=time-first.time;
          const speedCap=row.class==='vehicle'?15:4;
          // Avoid heading from sub-cell jitter or implausible identity jumps.
          if (elapsed>0 && distance>=1 && distance<=speedCap*elapsed+2) {
            track.angle=Math.atan2(dy,dx);
          }
        }
        track.points.push({time,x:row.position_m[0],y:row.position_m[1]});
      }
      // Retain the last motion direction at stops while the same track stays active.
      const angle=track.angle;
      headings.set(String(row.id), angle);
      tracks.set(key,track);
    }
    for (const [key,track] of tracks) if (time-track.seen>2) tracks.delete(key);
    return headings;
  });
}
