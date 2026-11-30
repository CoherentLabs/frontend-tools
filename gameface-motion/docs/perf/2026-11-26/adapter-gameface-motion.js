// gameface-motion 0.1: each group's scenario becomes one library animation;
// a trigger plays it on the group's tiles (one tween per group, Typed OM
// writes by the package's write layer), an interrupt reverses it.
(function () {
  var B = BENCH, motion, groups;

  // Bench stop keys -> gameface-motion tracks.
  function trackValue(k, stop) {
    switch (k) {
      case "x": return [ "x", stop.x + "px" ];
      case "r": return [ "rotate", stop.r + "deg" ];
      case "s": return [ "scale", stop.s ];
      case "op": return [ "opacity", stop.op ];
      case "left": return [ "left", stop.left + "px" ];
      case "w": return [ "width", stop.w + "px" ];
      case "cr": return [ "background-color", B.colorString(stop) ];
      case "br": case "bl": return [ "filter", B.filterString(stop) ];
    }
    return null;
  }

  function animation(sc, dur) {
    var tracks = {};
    B.tracks(sc).forEach(function (k) {
      sc.stops.forEach(function (stop) {
        var tv = trackValue(k, stop);
        (tracks[tv[0]] = tracks[tv[0]] || []).push({ at: Math.round(stop.o * dur), to: tv[1] });
      });
    });
    return { duration: dur, ease: "linear", tracks: tracks };
  }

  B.adapter = {
    init: function (ctx) {
      var sc = ctx.sc, animations = {};
      groups = ctx.groups;
      for (var g = 0; g < sc.groups; g++) { animations["g" + g] = animation(sc, sc.dur[g]); }
      motion = gamefaceMotion.createMotion({
        root: ctx.root,
        data: { schemaVersion: 1 },
        library: { schemaVersion: 1, animations: animations },
      });
    },
    // Restart from stop 0: the new playback replaces the previous one on the
    // same properties (the write layer drops the older channel), as in real use.
    trigger: function (g) { motion.play(groups[g], "g" + g); },
    // One playback is shared by the group, so reversing it once reverses every tile.
    interrupt: function (g) { motion.reverse(groups[g][0]); },
  };
})();
