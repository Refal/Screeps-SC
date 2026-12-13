module.exports.cache = {};
module.exports.cacheVersion = {};
module.exports.inFlight = {};
module.exports.lastFailedAt = {};
module.exports.refreshTimer = false;
module.exports.renderTimer = false;
module.exports.roomNameObserver = false;
module.exports.observedElement = false;
module.exports.lastPaintKey = false;
module.exports.userIdTimeoutMs = 10000;
module.exports.fetchTimeoutMs = 60000;
module.exports.refreshMs = 600000;
module.exports.renderMs = 1000;
module.exports.alpha = 0.3;
module.exports.prefix = "botroom-";
module.exports.defaultShard = "shard3";
module.exports.siegePath = "siegeCampaigns";
module.exports.denialPath = "remoteDenial";
module.exports.remotesPath = "dynamicRemotes";
module.exports.territoryPath = "territoryRooms";
module.exports.precedence = [
  "home", "siege", "denial", "protect", "keeper", "mineral", "newHome", "remote", "territory",
];
module.exports.colors = {
  home: "0,160,0",
  siege: "220,20,20",
  denial: "255,140,0",
  protect: "30,70,230",
  keeper: "140,40,190",
  mineral: "0,150,150",
  newHome: "240,220,0",
  remote: "100,180,255",
  territory: "140,140,140",
};
module.exports.templateCategory = {
  protect: "protect",
  keeperSource: "keeper",
  mineralOnly: "mineral",
  newHome: "newHome",
  newHomeOneSource: "newHome",
  oneSource: "remote",
  twoSource: "remote",
};
module.exports.zoomCell = { 1: 20, 2: 50 };

module.exports.init = function () {
  module.exports.refreshTimer = setInterval(function () {
    if (window.location.href.indexOf("#!/map") === -1) {
      return;
    }
    module.exports.fetchShard(module.getCurrentShard() || module.exports.defaultShard);
  }, module.exports.refreshMs);

  module.exports.renderTimer = setInterval(function () {
    module.exports.updateWhenReady();
  }, module.exports.renderMs);

  module.exports.updateWhenReady();
};

module.exports.updateWhenReady = function () {
  if (window.location.href.indexOf("#!/map") === -1) {
    return;
  }
  if (!module.isScopeReady("page-content", "WorldMap", ["WorldMap.sectors"])) {
    return;
  }
  module.exports.update();
};

module.exports.decode = function (data) {
  if (typeof data !== "string" || data.indexOf("gz:") !== 0) {
    return Promise.resolve(null);
  }

  var binary = atob(data.slice(3));
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text().then(function (text) {
    return JSON.parse(text);
  });
};

module.exports.classify = function (parts) {
  var byCategory = {
    home: [],
    siege: [],
    denial: [],
    protect: [],
    keeper: [],
    mineral: [],
    newHome: [],
    remote: [],
    territory: [],
  };

  byCategory.home = parts.homeRooms || [];

  var siege = parts.siegeCampaigns || {};
  Object.keys(siege).forEach(function (room) {
    if (siege[room] && siege[room].outcome === undefined) {
      byCategory.siege.push(room);
    }
  });

  var denial = parts.remoteDenial || {};
  Object.keys(denial).forEach(function (account) {
    byCategory.denial = byCategory.denial.concat(Object.keys((denial[account] && denial[account].rooms) || {}));
  });

  var remotes = parts.dynamicRemotes || {};
  Object.keys(remotes).forEach(function (key) {
    var category = module.exports.templateCategory[remotes[key].template];
    if (category) {
      byCategory[category].push(remotes[key].remoteRoomName);
    }
  });

  byCategory.territory = parts.territoryRooms || [];

  var result = new Map();
  module.exports.precedence.forEach(function (category) {
    byCategory[category].forEach(function (room) {
      if (!result.has(room)) {
        result.set(room, category);
      }
    });
  });
  return result;
};

module.exports.fetchShard = function (shard) {
  var startedAt = module.exports.inFlight[shard];
  if (startedAt && Date.now() - startedAt < module.exports.fetchTimeoutMs) {
    return;
  }
  module.exports.inFlight[shard] = Date.now();

  var memoryPaths = [
    module.exports.siegePath,
    module.exports.denialPath,
    module.exports.remotesPath,
    module.exports.territoryPath,
  ];
  var failed = [];
  var parts = {};
  var pending = memoryPaths.length + 1;

  var finish = function () {
    pending--;
    if (pending > 0) {
      return;
    }
    delete module.exports.inFlight[shard];
    var categories;
    if (!failed.length) {
      try {
        categories = module.exports.classify(parts);
      } catch (error) {
        console.error("Map Bot Rooms: cannot classify " + shard, error);
        failed.push("classify");
      }
    }
    if (failed.length) {
      module.exports.lastFailedAt[shard] = Date.now();
      console.error("Map Bot Rooms: request failed for " + failed.join(", ") + " on " + shard);
      return;
    }
    delete module.exports.lastFailedAt[shard];
    module.exports.cache[shard] = categories;
    module.exports.cacheVersion[shard] = (module.exports.cacheVersion[shard] || 0) + 1;
    module.exports.updateWhenReady();
  };

  memoryPaths.forEach(function (path) {
    var url = "https://screeps.com/api/user/memory?path=" + path + "&shard=" + shard;
    module.ajaxGet(url, function (response) {
      if (!response) {
        failed.push(path);
        finish();
        return;
      }
      module.exports.decode(response.data).then(
        function (value) {
          parts[path] = value;
          finish();
        },
        function (error) {
          console.error("Map Bot Rooms: cannot decode " + path, error);
          failed.push(path);
          finish();
        },
      );
    });
  });

  var userIdSettled = false;
  var userIdTimer = setTimeout(function () {
    if (userIdSettled) {
      return;
    }
    userIdSettled = true;
    failed.push("user/rooms (no user id)");
    finish();
  }, module.exports.userIdTimeoutMs);

  module.getUserId(function (userId) {
    if (userIdSettled) {
      return;
    }
    userIdSettled = true;
    clearTimeout(userIdTimer);
    module.ajaxGet("https://screeps.com/api/user/rooms?id=" + userId, function (response) {
      if (!response) {
        failed.push("user/rooms");
      } else {
        parts.homeRooms = (response.shards && response.shards[shard]) || [];
      }
      finish();
    });
  });
};

module.exports.makeNode = function (id, category, size, left, top) {
  var node = document.createElement("div");
  node.id = id;
  var css =
    "z-index: 1; position: absolute; pointer-events: none; width: " + size + "px; height: " + size + "px;" +
    " left: " + left + "px; top: " + top + "px;" +
    " background: rgba(" + module.exports.colors[category] + "," + module.exports.alpha + ");";
  node.setAttribute("style", css);
  node.title = category;
  return node;
};

module.exports.update = function () {
  module.getScopeData(
    "page-content",
    "WorldMap",
    ["WorldMap.sectors"],
    function (worldMap) {
      var shard = module.getCurrentShard() || module.exports.defaultShard;
      var categories = module.exports.cache[shard];

      if (!categories) {
        var failedAt = module.exports.lastFailedAt[shard];
        if (!failedAt || Date.now() - failedAt >= module.exports.refreshMs) {
          module.exports.fetchShard(shard);
        }
        return;
      }

      var paintKey = shard + "|" + worldMap.zoom + "|" + module.exports.cacheVersion[shard];
      if (paintKey !== module.exports.lastPaintKey) {
        module.exports.lastPaintKey = paintKey;
        $("[id^=" + module.exports.prefix + "]").remove();
      }

      module.exports.watchRoomPanel(categories);

      if (worldMap.zoom == 2) {
        module.exports.renderSectors2(worldMap, categories);
      } else if (worldMap.zoom == 1) {
        module.exports.renderSectors1(worldMap, categories);
      }
    },
  );
};

module.exports.renderSectors2 = function (worldMap, categories) {
  var prefix = module.exports.prefix;
  var size = module.exports.zoomCell[2];

  for (var sectorId in worldMap.sectors) {
    var sector = worldMap.sectors[sectorId];

    if (!sector.rooms) {
      continue;
    }

    var canvaElement = $("#" + sector.id);

    if (canvaElement.length === 0) {
      continue;
    }

    var x = 0;
    var y = 0;
    var rooms = sector.rooms.split(",");
    var wanted = [];
    var wantedIds = {};

    for (var i = 0; i < rooms.length; i++) {
      if (i % 4 == 0 && i != 0) {
        y = 1;
        x += 1;
      } else {
        y += 1;
      }

      var category = categories.get(rooms[i]);
      if (!category) {
        continue;
      }

      var id = prefix + sector.firstRoomName + "-" + rooms[i];
      wantedIds[id] = true;
      wanted.push({ id: id, category: category, left: x * size, top: (y - 1) * size });
    }

    canvaElement.siblings("[id^=" + prefix + "]").each(function () {
      if (!wantedIds[this.id]) {
        $(this).remove();
      }
    });

    for (var j = 0; j < wanted.length; j++) {
      var item = wanted[j];
      if (canvaElement.siblings("#" + item.id).length === 0) {
        canvaElement.after(module.exports.makeNode(item.id, item.category, size, item.left, item.top));
      }
    }
  }
};

module.exports.renderSectors1 = function (worldMap, categories) {
  var prefix = module.exports.prefix;
  var size = module.exports.zoomCell[1];
  var sectorMapping = {};

  for (var sectorName in worldMap.sectors) {
    var mapped = worldMap.sectors[sectorName];
    sectorMapping[mapped.firstRoomName] = mapped;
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

    var $sectorEle = $(sectorEle);
    var sector = sectorMapping[match.pop()];

    if (!sector || !sector.rooms) {
      continue;
    }

    var x = 0;
    var y = 0;
    var rooms = sector.rooms.split(",");
    var wanted = [];
    var wantedIds = {};

    for (var i = 0; i < rooms.length; i++) {
      if (i % 10 == 0 && i != 0) {
        y = 1;
        x += 1;
      } else {
        y += 1;
      }

      var category = categories.get(rooms[i]);
      if (!category) {
        continue;
      }

      var id = prefix + "1-" + sector.firstRoomName + "-" + rooms[i];
      wantedIds[id] = true;
      wanted.push({ id: id, category: category, left: x * size, top: (y - 1) * size });
    }

    $sectorEle.find("[id^=" + prefix + "]").each(function () {
      if (!wantedIds[this.id]) {
        $(this).remove();
      }
    });

    for (var j = 0; j < wanted.length; j++) {
      var item = wanted[j];
      if ($sectorEle.children("#" + item.id).length === 0) {
        $sectorEle.append(module.exports.makeNode(item.id, item.category, size, item.left, item.top));
      }
    }
  }
};

module.exports.showPanelLine = function (categories) {
  var roomElement = document.getElementsByClassName("room-name ng-binding")[0];
  if (!roomElement) {
    return;
  }

  var id = module.exports.prefix + "panel";
  $("#" + id).remove();

  var roomName = roomElement.innerText.replace("Room", "").trim();
  var category = categories.get(roomName);
  if (!category) {
    return;
  }

  var div = document.createElement("div");
  div.id = id;
  var label = document.createElement("label");
  label.innerText = "Bot: ";
  var span = document.createElement("span");
  span.innerText = category;
  span.setAttribute("style", "color:#bbb");
  label.appendChild(span);
  div.appendChild(label);
  roomElement.parentNode.appendChild(div);
};

module.exports.watchRoomPanel = function (categories) {
  var roomNameElement = document.getElementsByClassName("room-name ng-binding")[0];
  if (!roomNameElement) {
    return;
  }

  if (module.exports.observedElement !== roomNameElement) {
    if (module.exports.roomNameObserver && typeof module.exports.roomNameObserver.disconnect === "function") {
      module.exports.roomNameObserver.disconnect();
    }
    module.exports.observedElement = roomNameElement;
    module.exports.roomNameObserver = new MutationObserver(function () {
      var current = module.exports.cache[module.getCurrentShard() || module.exports.defaultShard];
      if (current) {
        module.exports.showPanelLine(current);
      }
    });
    module.exports.roomNameObserver.observe(roomNameElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  if (!document.getElementById(module.exports.prefix + "panel")) {
    module.exports.showPanelLine(categories);
  }
};
