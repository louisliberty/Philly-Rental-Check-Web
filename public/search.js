(function () {
  var input = document.querySelector("[data-search]");
  var out = document.querySelector("[data-results]");
  if (!input || !out) return;
  var base = document.documentElement.getAttribute("data-base") || "/";
  var indexPromise = null;

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(base + "search-index.json").then(function (response) {
        if (!response.ok) throw new Error("index");
        return response.json();
      });
    }
    return indexPromise;
  }

  function render(rows) {
    out.replaceChildren();
    if (!rows.length) {
      var empty = document.createElement("p");
      empty.className = "note";
      empty.textContent = "No matches in the published index. Try a street, or use the neighborhood and company links.";
      out.appendChild(empty);
      return;
    }
    var list = document.createElement("ul");
    list.className = "results";
    rows.forEach(function (row) {
      var item = document.createElement("li");
      var link = document.createElement("a");
      link.href = base + row[1];
      link.textContent = row[2];
      var meta = document.createElement("small");
      meta.textContent = row[3];
      item.append(link, meta);
      list.appendChild(item);
    });
    out.appendChild(list);
  }

  var timer = 0;
  async function run() {
    var query = input.value.trim().toLowerCase();
    if (query.length < 2) {
      out.replaceChildren();
      return;
    }
    var terms = query.split(/\s+/).filter(Boolean);
    try {
      var data = await loadIndex();
      var hits = [];
      for (var i = 0; i < data.length; i += 1) {
        var hay = data[i][4] || "";
        var ok = true;
        for (var t = 0; t < terms.length; t += 1) {
          if (hay.indexOf(terms[t]) === -1) {
            ok = false;
            break;
          }
        }
        if (ok) {
          hits.push(data[i]);
          if (hits.length === 12) break;
        }
      }
      render(hits);
    } catch (error) {
      out.replaceChildren();
      var fail = document.createElement("p");
      fail.className = "note";
      fail.textContent = "The search index did not load. The links below still work.";
      out.appendChild(fail);
    }
  }

  input.addEventListener("focus", loadIndex);
  input.addEventListener("input", function () {
    window.clearTimeout(timer);
    timer = window.setTimeout(run, 60);
  });

  var params = new URLSearchParams(window.location.search);
  var initial = params.get("q");
  if (initial) {
    input.value = initial;
    run();
  }
})();
