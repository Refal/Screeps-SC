module.exports.battles = [];
module.exports.refreshTimer = null;
module.exports.renderTimer = null;
module.exports.lastZoom = null;
module.exports.lastLogKey = null;
module.exports.layerName = "sc-battles";
module.exports.lastPaintKey = false;
module.exports.drawingLayer = false;
module.exports.panelElement = false;
module.exports.panelObserver = false;
module.exports.visibleBattles = {};
module.exports.maxAgeMs = 7 * 24 * 3600 * 1000;

module.exports.init = function () {
  module.exports.fetchBattles();

  module.exports.refreshTimer = setInterval(function () {
    if (window.location.href.indexOf("#!/map") === -1) {
      return;
    }
    module.exports.fetchBattles();
  }, 60000);

  // The extension only pushes 'update' on tab navigation, never on map
  // pan/zoom -- but the client recycles sector containers while panning, so
  // markers must be re-anchored far more often than the 60s refetch. This
  // tick is DOM-only (no network) and cheap.
  module.exports.renderTimer = setInterval(function () {
    if (window.location.href.indexOf("#!/map") === -1) {
      return;
    }
    module.exports.update();
  }, 1000);
};

module.exports.fetchBattles = function () {
  module.dispatchEvent(
    {
      event: "xhttp",
      url: "https://www.leagueofautomatednations.com/vk/battles_full.json",
    },
    function (response) {
      try {
        if (!response.data) {
          throw new Error("Empty response data");
        }

        var parsed =
          typeof response.data === "string"
            ? JSON.parse(response.data)
            : response.data;

        if (Array.isArray(parsed)) {
          module.exports.battles = parsed;
        } else if (parsed && Array.isArray(parsed.battles)) {
          module.exports.battles = parsed.battles;
        } else if (parsed && Array.isArray(parsed.records)) {
          module.exports.battles = parsed.records;
        } else {
          module.exports.battles = [];
          throw new Error(
            "Data is not an array (checked root, .battles, and .records)",
          );
        }
      } catch (e) {
        console.error("Map Battles: Error parsing battles data:", e);
        module.exports.battles = [];
      }

      console.log("Map Battles: Loaded " + module.exports.battles.length + " battles");

      $("[id^=battle-marker-]").remove();
      module.exports.update();
    },
  );
};

module.exports.update = function () {
  var mapElement = module.exports.getMapElement();
  if (mapElement) {
    module.exports.renderMapLayer(mapElement);
    return;
  }
  // Check the scope synchronously first: getScopeData would otherwise poll
  // for ~5s and then console.error. The render timer retries every second.
  if (!module.isScopeReady("page-content", "WorldMap", ["WorldMap.sectors"])) {
    return;
  }

  module.getScopeData(
    "page-content",
    "WorldMap",
    ["WorldMap.sectors"],
    function (worldMap) {
      var shard = module.getCurrentShard() || "shard3";
      var minSetting = (module.config && module.config.minClassification) || "2";

      if (minSetting === "Off") {
        $("[id^=battle-marker-]").remove();
        return;
      }

      var minLevel = parseInt(minSetting, 10) || 0;

      var battlesByRoom = {};
      (module.exports.battles || []).forEach(function (battle) {
        if (battle.shard !== shard) {
          return;
        }
        if ((parseInt(battle.classification, 10) || 0) < minLevel) {
          return;
        }
        battlesByRoom[battle.room] = battle;
      });

      // update() now runs once a second, so only log when something changed.
      var logKey =
        shard + "|" + worldMap.zoom + "|" + Object.keys(battlesByRoom).sort().join(",");

      if (logKey !== module.exports.lastLogKey) {
        module.exports.lastLogKey = logKey;
        console.log(
          "Map Battles: shard=" + shard +
          " zoom=" + worldMap.zoom +
          " qualifyingRooms=" + Object.keys(battlesByRoom).length +
          " (" + Object.keys(battlesByRoom).join(",") + ")",
        );
      }

      // Each zoom level renders into a different set of containers, so
      // markers from the previous level would never be pruned by the new
      // level's per-container sweep.
      if (module.exports.lastZoom !== worldMap.zoom) {
        module.exports.lastZoom = worldMap.zoom;
        $("[id^=battle-marker-]").remove();
      }

      if (worldMap.zoom == 3) {
        module.exports.renderZoom3(battlesByRoom);
      } else if (worldMap.zoom == 2) {
        module.exports.renderZoom2(worldMap, battlesByRoom);
      } else if (worldMap.zoom == 1) {
        module.exports.renderZoom1(worldMap, battlesByRoom);
      } else {
        $("[id^=battle-marker-]").remove();
      }
    },
  );
};

module.exports.renderMapLayer = function (element) {
  var engine = element["@screeps/map"];
  if (!engine || !engine.getLayer("visual")) {
    return;
  }

  var shard = module.getCurrentShard() || "shard3";
  var minSetting = (module.config && module.config.minClassification) || "2";
  var minLevel = parseInt(minSetting, 10) || 0;
  var oldest = Date.now() - module.exports.maxAgeMs;
  var battlesByRoom = {};

  if (minSetting !== "Off") {
    module.exports.battles.forEach(function (battle) {
      if (
        battle.shard === shard &&
        (parseInt(battle.classification, 10) || 0) >= minLevel &&
        Date.parse(battle.lastseen) >= oldest
      ) {
        battlesByRoom[battle.room] = battle;
      }
    });
  }

  module.exports.visibleBattles = battlesByRoom;

  var rooms = Object.keys(battlesByRoom).sort();
  var paintKey = shard + "|" + rooms.map(function (room) {
    return room + ":" + battlesByRoom[room].classification;
  }).join(",");

  module.exports.paintLayer(engine, paintKey, rooms.map(function (room) {
    var color = module.exports.getBattleColor(battlesByRoom[room].classification);
    return {
      t: "c", n: room, x: 41, y: 9,
      s: {
        radius: 5, fill: parseInt(color.slice(1), 16),
        stroke: 0x000001, strokeWidth: 1, opacity: 1,
      },
    };
  }));
  module.exports.watchRoomPanel();
};

module.exports.getPanelText = function (roomName) {
  var battle = module.exports.visibleBattles[roomName];
  if (!battle) {
    return "";
  }

  var participants = module.exports.getBattleParticipants(battle);
  var hours = Math.floor((Date.now() - Date.parse(battle.lastseen)) / 3600000);
  var age = hours < 1 ? "under 1h ago" : hours < 48 ? hours + "h ago" : Math.floor(hours / 24) + "d ago";
  return "lvl " + battle.classification + ", " + participants.attackers +
    " \u2192 " + participants.defenders + ", " + age;
};

module.exports.getMapElement = function () {
  return document.querySelector("app-world-map-map");
};

module.exports.paintLayer = function (engine, paintKey, visuals) {
  var layer = engine.getLayer(module.exports.layerName);
  if (!layer) {
    if (!visuals.length) {
      return;
    }
    layer = new (engine.getLayer("visual").constructor)();
    layer.name = module.exports.layerName;
    engine.addLayer(layer, true);
    module.exports.lastPaintKey = false;
    module.exports.drawingLayer = false;
  }

  // draw() adds its shapes asynchronously, so a clear() during a pending draw
  // would leave that draw's shapes behind. The next tick repaints instead.
  if (module.exports.drawingLayer || paintKey === module.exports.lastPaintKey) {
    return;
  }

  module.exports.lastPaintKey = paintKey;
  module.exports.drawingLayer = layer;
  layer.clear();
  Promise.resolve(layer.draw(visuals))
    .catch(function (error) {
      console.error("Map Battles: cannot draw map layer", error);
    })
    .then(function () {
      if (module.exports.drawingLayer === layer) {
        module.exports.drawingLayer = false;
      }
    });
  engine.toggleLayer(module.exports.layerName, true);
};

module.exports.showPanelLine = function () {
  var roomElement = document.querySelector("app-world-tooltip .__room-name");
  if (!roomElement) {
    return;
  }

  var roomName = roomElement.innerText.replace("Room", "").trim();
  var text = module.exports.getPanelText(roomName) || "";
  var panel = document.getElementById("sc-panel-battle");

  if (panel && panel.parentNode === roomElement.parentNode && panel.dataset.text === text) {
    return;
  }
  if (panel) {
    panel.remove();
  }
  if (!text) {
    return;
  }

  var div = document.createElement("div");
  div.id = "sc-panel-battle";
  div.dataset.text = text;
  var label = document.createElement("label");
  label.innerText = "Battle: ";
  var span = document.createElement("span");
  span.innerText = text;
  span.setAttribute("style", "color:#bbb");
  label.appendChild(span);
  div.appendChild(label);
  roomElement.after(div);
};

module.exports.watchRoomPanel = function () {
  var roomNameElement = document.querySelector("app-world-tooltip .__room-name");

  if (roomNameElement && module.exports.panelElement !== roomNameElement) {
    if (module.exports.panelObserver) {
      module.exports.panelObserver.disconnect();
    }
    module.exports.panelElement = roomNameElement;
    module.exports.panelObserver = new MutationObserver(function () {
      module.exports.showPanelLine();
    });
    module.exports.panelObserver.observe(roomNameElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  module.exports.showPanelLine();
};

module.exports.renderZoom3 = function (battlesByRoom) {
  var visibleRoomElements = $("canvas.room-objects.ng-scope");

  for (var eleName in visibleRoomElements) {
    var element = visibleRoomElements[eleName];

    if (element.parentNode) {
      var roomName = element.attributes["app:game-map-room-objects"].value;
      var id = "battle-marker-" + roomName;

      var battleNodes = $(element.parentNode).children("[id^=battle-marker-]");
      var hasRoomNode = false;

      for (var i = 0; i < battleNodes.length; i++) {
        var nodeId = battleNodes[i].id;

        if (nodeId == id) {
          hasRoomNode = true;
        } else {
          $("#" + nodeId).remove();
        }
      }

      if (!hasRoomNode && battlesByRoom[roomName]) {
        var markerHtml = module.exports.makeMarkerHtml(id, battlesByRoom[roomName], 50);
        $(element.parentNode).append(markerHtml);
      }
    }
  }
};

module.exports.renderZoom2 = function (worldMap, battlesByRoom) {
  var sectors = worldMap.sectors;

  for (var sectorId in sectors) {
    var sector = sectors[sectorId];

    if (!sector.rooms) {
      continue;
    }

    var canvaElement = $(`#${sector.id}`);

    if (canvaElement.length === 0) {
      continue;
    }

    var x = 0;
    var y = 0;
    var rooms = sector.rooms.split(",");
    var wanted = [];
    var wantedIds = {};

    for (var i = 0; i < rooms.length; i++) {
      var roomName = rooms[i];

      if (i % 4 == 0 && i != 0) {
        y = 1;
        x += 1;
      } else {
        y += 1;
      }

      if (!battlesByRoom[roomName]) {
        continue;
      }

      var id = "battle-marker-" + sector.firstRoomName + "-" + roomName;
      wantedIds[id] = true;
      wanted.push({
        id: id,
        battle: battlesByRoom[roomName],
        left: (x + 1) * 50 - 50,
        top: (y - 1) * 50,
      });
    }

    // Prune before creating, and prune every battle marker in this container
    // regardless of which sector it was made for: the client recycles sector
    // containers while panning, so a marker left by the sector that used to
    // live here keeps its old left/top and ends up over an unrelated room.
    // See the same cleanup in modules/map.alliance.js.
    canvaElement.siblings("[id^=battle-marker-]").each(function () {
      if (!wantedIds[this.id]) {
        $(this).remove();
      }
    });

    for (var j = 0; j < wanted.length; j++) {
      var item = wanted[j];

      // Scoped to this container, not document-wide: a stale duplicate
      // elsewhere in the DOM must not block the correctly-placed marker.
      if (canvaElement.siblings("#" + item.id).length === 0) {
        var markerHtml = module.exports.makeMarkerHtml(
          item.id,
          item.battle,
          50,
          item.left,
          item.top,
        );
        canvaElement.after(markerHtml);
      }
    }
  }
};

module.exports.renderZoom1 = function (worldMap, battlesByRoom) {
  var sectorMapping = {};

  for (var sectorName in worldMap.sectors) {
    var sector = worldMap.sectors[sectorName];
    sectorMapping[sector.firstRoomName] = sector;
  }

  var sectorElements = $(".map-sector.map-sector--zoom1.ng-scope");

  for (var sectorId in sectorElements) {
    var sectorEle = sectorElements[sectorId];

    if (!sectorEle.style || !sectorEle.style.backgroundImage) {
      continue;
    }

    var match = sectorEle.style.backgroundImage.match(/zoom1\/(.*)\.png/);

    if (!match) {
      continue;
    }

    var firstRoomName = match.pop();
    var $sectorEle = $(sectorEle);
    var sector = sectorMapping[firstRoomName];

    if (!sector || !sector.rooms) {
      continue;
    }

    var x = 0;
    var y = 0;
    var rooms = sector.rooms.split(",");
    var wanted = [];
    var wantedIds = {};

    for (var i = 0; i < rooms.length; i++) {
      var roomName = rooms[i];

      if (i % 10 == 0 && i != 0) {
        y = 1;
        x += 1;
      } else {
        y += 1;
      }

      if (!battlesByRoom[roomName]) {
        continue;
      }

      var id = "battle-marker-1-" + sector.firstRoomName + "-" + roomName;
      wantedIds[id] = true;
      wanted.push({
        id: id,
        battle: battlesByRoom[roomName],
        left: (x + 1) * 20 - 20,
        top: (y - 1) * 20,
      });
    }

    // See renderZoom2: prune first, and prune markers from any sector.
    $sectorEle.find("[id^=battle-marker-]").each(function () {
      if (!wantedIds[this.id]) {
        $(this).remove();
      }
    });

    for (var j = 0; j < wanted.length; j++) {
      var item = wanted[j];

      if ($sectorEle.children("#" + item.id).length === 0) {
        var markerHtml = module.exports.makeMarkerHtml(
          item.id,
          item.battle,
          20,
          item.left,
          item.top,
        );
        $sectorEle.append(markerHtml);
      }
    }
  }
};

module.exports.makeMarkerHtml = function (id, battle, cellSize, left, top) {
  var color = module.exports.getBattleColor(battle.classification);
  var lastSeen = new Date(battle.lastseen).toLocaleString();
  var participants = module.exports.getBattleParticipants(battle);
  var title = `Battle Lvl ${battle.classification}\n${participants.attackers} -> ${participants.defenders}\nLast seen: ${lastSeen}\nID: ${battle.battleid}`;
  var url =
    battle.lastpvptick !== undefined
      ? `https://screeps.com/a/#!/history/${battle.shard}/${battle.room}?t=${battle.lastpvptick}`
      : `https://screeps.com/a/#!/room/${battle.shard}/${battle.room}`;
  var dotSize = Math.max(6, Math.round(cellSize * 0.35));

  var positionCss =
    left !== undefined && top !== undefined
      ? `position: absolute; left: ${left + cellSize - dotSize - 2}px; top: ${top + 2}px;`
      : `position: absolute; top: 2px; right: 2px;`;

  return `<a id="${id}" href="${url}" target="_blank" title="${title}"
      style="${positionCss} z-index: 2; width: ${dotSize}px; height: ${dotSize}px;
             border-radius: 50%; background: ${color};
             box-shadow: 0 0 2px rgba(0,0,0,0.8); border: 1px solid rgba(0,0,0,0.5);
             cursor: pointer; pointer-events: auto; display: block;"
      ></a>`;
};

// Battle records may have zero, one, or multiple participants per role
// (e.g. multi-player fights), so this groups by role rather than assuming
// a single attacker/defender pair.
module.exports.getBattleParticipants = function (battle) {
  var attackers = [];
  var defenders = [];

  (battle.participants || []).forEach(function (participant) {
    if (participant.role === "attacker") {
      attackers.push(participant.user);
    } else if (participant.role === "defender") {
      defenders.push(participant.user);
    }
  });

  return {
    attackers: attackers.length ? attackers.join(", ") : "Unknown",
    defenders: defenders.length ? defenders.join(", ") : "Unknown",
  };
};

module.exports.getBattleColor = function (classification) {
  var level = parseInt(classification, 10) || 0;

  switch (level) {
    case 0:
      return "#A9A9A9";
    case 1:
      return "#00CED1";
    case 2:
      return "#FFD700";
    case 3:
      return "#FF8C00";
    case 4:
      return "#FF4500";
    case 5:
      return "#DC143C";
    case 6:
      return "#FF00FF";
    case 7:
      return "#8B008B";
    default:
      if (level > 7) return "#FF0000";
      return "#FFFFFF";
  }
};
