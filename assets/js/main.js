(() => {
  "use strict";

  // Get the base path for asset URLs (handles both local and GitHub Pages deployment)
  function getBasePath() {
    // Get the directory containing this script
    const script = document.currentScript || Array.from(document.scripts).pop();
    if (!script) return '';
    
    // For GitHub Pages deployment, the script will be at /FILMS-Dataset/assets/js/main.js
    // We want to return /FILMS-Dataset/ so we can access /FILMS-Dataset/assets/
    const scriptPath = script.src;
    const match = scriptPath.match(/^(.*?)assets\/js\/main\.js/);
    if (match) {
      return match[1];
    }
    return '';
  }

  const basePath = getBasePath();

  function createAssetUrl(path) {
    return basePath + path;
  }

  const menuToggle = document.querySelector("#menu-toggle");
  const navigation = document.querySelector("#site-nav");

  if (menuToggle && navigation) {
    menuToggle.addEventListener("click", () => {
      const expanded = menuToggle.getAttribute("aria-expanded") === "true";
      menuToggle.setAttribute("aria-expanded", String(!expanded));
      navigation.classList.toggle("open", !expanded);
    });

    navigation.addEventListener("click", (event) => {
      if (event.target.closest("a")) {
        menuToggle.setAttribute("aria-expanded", "false");
        navigation.classList.remove("open");
      }
    });
  }

  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const citation = document.getElementById(button.dataset.copyTarget);
      const status = document.querySelector("#citation-copy-status");
      if (!citation || !status) {
        throw new Error("The citation copy control is missing its citation text or status element.");
      }

      try {
        await navigator.clipboard.writeText(citation.textContent);
        status.textContent = `${button.dataset.format} citation copied.`;
      } catch {
        status.textContent = "Copy failed. Select and copy the citation text manually.";
      }
    });
  });

  // Data browser with language cards
  const languageSearch = document.getElementById("language-search");
  const filterResource = document.getElementById("filter-resource");
  const cardsContainer = document.getElementById("language-cards-container");
  const filesTbody = document.getElementById("files-tbody");

  let allLanguages = [];
  let allFiles = [];
  let pronFormats = {};
  let selectedFiles = new Set();

  function formatBytes(bytes) {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
  }

  function formatNumber(num) {
    if (!num) return "—";
    return Math.round(num).toLocaleString();
  }

  function normalizeLanguageName(fullName) {
    return fullName
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[\(\)]/g, '')
      .replace(/-/g, '_');
  }

  let statsData = {};

  async function loadStats() {
    try {
      // Load both raw and filtered stats
      const rawResponse = await fetch(createAssetUrl("assets/tsv/raw_stats.tsv"));
      const filteredResponse = await fetch(createAssetUrl("assets/tsv/filtered_stats.tsv"));
      
      if (!rawResponse.ok || !filteredResponse.ok) return;
      
      const rawText = await rawResponse.text();
      const filteredText = await filteredResponse.text();
      
      const parseStats = (text) => {
        const lines = text.trim().split("\n");
        const headers = lines[0].split("\t");
        const stats = {};
        
        // Helper function to safely get a value from values array
        const getValue = (values, columnName) => {
          const idx = headers.indexOf(columnName);
          if (idx < 0 || idx >= values.length) return 0;
          const val = parseInt(values[idx]);
          return isNaN(val) ? 0 : val;
        };
        
        lines.slice(1).forEach((line) => {
          if (!line.trim()) return; // Skip empty lines
          const values = line.split("\t");
          if (!values[0]) return; // Skip if no language name
          const language = values[0];
          stats[language] = {
            word_tokens: getValue(values, "Word token number"),
            word_types: getValue(values, "Word type number"),
            char_bigrams_tokens: getValue(values, "Character bigram token number"),
            char_bigrams_types: getValue(values, "Character bigram type number"),
            char_unigrams_tokens: getValue(values, "Character unigram token number"),
            char_unigrams_types: getValue(values, "Character unigram type number"),
            char_trigrams_tokens: getValue(values, "Character trigram token number"),
            char_trigrams_types: getValue(values, "Character trigram type number"),
            char_quadgrams_tokens: getValue(values, "Character quadgram token number"),
            char_quadgrams_types: getValue(values, "Character quadgram type number"),
            // Linguistically annotated columns
            word_tokens_ling: getValue(values, "Word token number (Linguistically annotated)"),
            word_types_ling: getValue(values, "Word type number (Linguistically annotated)"),
          };
        });
        return stats;
      };
      
      const rawStats = parseStats(rawText);
      const filteredStats = parseStats(filteredText);
      
      // Store both
      Object.keys(rawStats).forEach((lang) => {
        if (!statsData[lang]) statsData[lang] = {};
        statsData[lang].raw = rawStats[lang];
        statsData[lang].filtered = filteredStats[lang];
      });
    } catch (error) {
      console.warn("Could not load stats data:", error);
    }
  }

  async function loadCatalog() {
    try {
      const response = await fetch(createAssetUrl("assets/catalog.json"));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading catalog.json`);
      }
      const catalog = await response.json();
      
      if (!catalog.languages || !Array.isArray(catalog.languages)) {
        throw new Error("Invalid catalog: languages array missing");
      }

      // Store pronunciation formats
      pronFormats = catalog.pron_formats || {};

      // Store languages and flatten files
      allLanguages = catalog.languages;
      allFiles = [];
      
      catalog.languages.forEach((lang) => {
        if (!lang.branches) {
          console.warn("Language missing branches:", lang.full_name);
          return;
        }

        Object.entries(lang.branches).forEach(([branch, dataTypes]) => {
          if (!dataTypes || typeof dataTypes !== "object") return;

          Object.entries(dataTypes).forEach(([dataType, entries]) => {
            if (!Array.isArray(entries)) return;

            entries.forEach((entry) => {
              allFiles.push({
                ...entry,
                language: lang.full_name,
                iso_code: lang.iso_code,
                branch,
                data_type: dataType,
              });
            });
          });
        });
      });

      if (allLanguages.length === 0) {
        cardsContainer.innerHTML = `<div style="color: var(--error, #d32f2f); padding: 2rem;">Error: No languages found in catalog</div>`;
        return;
      }

      await loadStats();
      populateFilterOptions();
      renderLanguageCards();
      renderFileTable();
      setupEventListeners();
      
      // Set default version filter to latest (v2.0.0)
      const versionFilter = document.getElementById("filter-version");
      if (versionFilter) {
        const options = Array.from(versionFilter.options).map(opt => opt.value).filter(val => val !== "");
        const latestVersion = options.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
        if (latestVersion) {
          versionFilter.value = latestVersion;
          renderFileTable();
        }
      }
    } catch (error) {
      console.error("Catalog load error:", error);
      cardsContainer.innerHTML = `<div style="color: var(--error, #d32f2f); padding: 2rem;">Error loading catalog: ${error.message}</div>`;
      filesTbody.innerHTML = `<tr><td colspan="11" style="text-align: center; color: var(--error, #d32f2f); padding: 2rem;">Error loading catalog: ${error.message}</td></tr>`;
    }
  }

  function renderLanguageCards() {
    const searchTerm = (languageSearch.value || "").toLowerCase();
    const resourceLevel = filterResource.value;

    const filteredLanguages = allLanguages.filter((lang) => {
      const matchesSearch =
        lang.full_name.toLowerCase().includes(searchTerm) ||
        lang.iso_code.toLowerCase().includes(searchTerm);
      
      // Check if any files in this language match the resource level
      let matchesResource = resourceLevel === "";
      if (!matchesResource && lang.branches) {
        Object.values(lang.branches).forEach((dataTypes) => {
          Object.values(dataTypes).forEach((entries) => {
            if (Array.isArray(entries)) {
              entries.forEach((entry) => {
                // Normalize resource level for comparison (lowercase, replace spaces with underscores)
                const normalizedLevel = (entry.resource_level || "").toLowerCase().replace(/ /g, "_");
                
                // High includes very_high, all others are exact matches
                if (resourceLevel === "high") {
                  if (normalizedLevel === "high" || normalizedLevel === "very_high") {
                    matchesResource = true;
                  }
                } else if (normalizedLevel === resourceLevel) {
                  matchesResource = true;
                }
              });
            }
          });
        });
      }
      
      return matchesSearch && matchesResource;
    });

    if (filteredLanguages.length === 0) {
      cardsContainer.innerHTML = `<div style="text-align: center; padding: 2rem; color: var(--muted);">No languages match your filters.</div>`;
      return;
    }

    cardsContainer.innerHTML = filteredLanguages
      .map((lang) => createLanguageCard(lang))
      .join("");

    // Add event listeners to collapse buttons
    document.querySelectorAll(".language-card-toggle").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const card = e.currentTarget.closest(".language-card");
        card.classList.toggle("expanded");
      });
    });

    // Add event listeners to version tabs
    document.querySelectorAll(".version-tab").forEach((tab) => {
      tab.addEventListener("click", (e) => {
        const version = e.currentTarget.dataset.version;
        const card = e.currentTarget.closest(".language-card");
        
        // Update active tab
        card.querySelectorAll(".version-tab").forEach(t => t.classList.remove("active"));
        e.currentTarget.classList.add("active");
        
        // Show/hide version content
        card.querySelectorAll(".version-content").forEach(content => {
          content.style.display = content.dataset.version === version ? "block" : "none";
        });
      });
    });

    // Add event listeners to download buttons
    document.querySelectorAll(".download-file-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const url = btn.dataset.url;
        const name = btn.dataset.name;
        downloadFile(url, name);
      });
    });
  }

  function createLanguageCard(lang) {
    if (!lang.branches) {
      console.warn("Language missing branches:", lang);
      return "";
    }

    // Collect all files to get unique resource levels and versions
    const allLangFiles = [];
    Object.entries(lang.branches).forEach(([branch, dataTypes]) => {
      Object.entries(dataTypes).forEach(([dataType, entries]) => {
        allLangFiles.push(...entries);
      });
    });

    const fileCount = allLangFiles.length;
    
    // Get available versions (sorted descending so 2.0.0 comes before 1.0.0)
    const availableVersions = [...new Set(allLangFiles.map(f => f.version))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    const defaultVersion = availableVersions.includes("2.0.0") ? "2.0.0" : availableVersions[0];
    const latestVersion = availableVersions[0]; // Most recent version for card display
    
    // Get files from the latest version only for card display
    const latestVersionFiles = allLangFiles.filter(f => f.version === latestVersion);
    const latestFilteredFiles = latestVersionFiles.filter(f => f.processing === "filtered");
    const latestResourceLevels = [...new Set(latestVersionFiles.map(f => f.resource_level))].sort();
    
    // Convert resource levels to CSS class format (lowercase, underscores instead of spaces)
    const normalizeResourceLevel = (level) => (level || "").toLowerCase().replace(/ /g, "_");

    // Create colored badges only from latest version with "Resource" suffix
    const resourceBadges = latestResourceLevels
      .map(level => `<span class="resource-level-badge ${normalizeResourceLevel(level)}">${level || ""} Resource</span>`)
      .join("");

    // Get the filtered resource level for card background from latest version (or fall back to first if no filtered)
    const latestFilteredResourceLevels = [...new Set(latestFilteredFiles.map(f => f.resource_level))].sort();
    const cardResourceLevelForClass = latestFilteredResourceLevels.length > 0 ? latestFilteredResourceLevels[0] : latestResourceLevels[0];
    const cardResourceClass = cardResourceLevelForClass ? `resource-${normalizeResourceLevel(cardResourceLevelForClass)}` : "";

    // Get stats for this language
    const stats = statsData[`${normalizeLanguageName(lang.full_name)}-${lang.iso_code}`] || {};
    const statsHtml = stats.word_tokens ? `
      <div class="card-stats">
        <div class="stat-item">
          <span class="stat-label">Word tokens</span>
          <span class="stat-value">${formatNumber(stats.word_tokens)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Word types</span>
          <span class="stat-value">${formatNumber(stats.word_types)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Char bigrams</span>
          <span class="stat-value">${formatNumber(stats.char_bigrams_tokens)}</span>
        </div>
      </div>
    ` : "";

    // Create version tabs (always show, even for single version)
    let versionTabsHtml = "";
    if (availableVersions.length > 0) {
      versionTabsHtml = `
        <div class="version-tabs">
          ${availableVersions.map(v => `
            <button class="version-tab ${v === defaultVersion ? "active" : ""}" data-version="${v}">
              v${v}
            </button>
          `).join("")}
        </div>
      `;
    }

    // Create content for each version
    const versionContents = {};
    availableVersions.forEach(version => {
      versionContents[version] = createOrganizedContent(lang, version);
    });

    // Create version content divs (all hidden except default)
    const versionContentsHtml = availableVersions.map(v => `
      <div class="version-content" data-version="${v}" ${v !== defaultVersion ? 'style="display: none;"' : ''}>
        ${versionContents[v]}
      </div>
    `).join("");

    return `
      <div class="language-card ${cardResourceClass}">
        <button type="button" class="language-card-toggle" aria-expanded="false">
          <div class="card-header">
            <strong>${lang.full_name || "Unknown"}</strong>
            <span class="card-meta">${lang.iso_code || ""} · ${fileCount} files${resourceBadges}</span>
          </div>
        </button>
        <div class="card-content">
          ${statsHtml}
          ${versionTabsHtml}
          ${versionContentsHtml}
        </div>
      </div>
    `;
  }

  function createOrganizedContent(lang, version) {
    // Organize: Category -> Subcategory -> Processing -> Files
    const organized = {};

    Object.entries(lang.branches).forEach(([branch, dataTypes]) => {
      Object.entries(dataTypes).forEach(([dataType, entries]) => {
        // Filter entries by version
        const versionEntries = entries.filter(e => e.version === version);
        if (versionEntries.length === 0) return;

        let category, subcategory;

        if (branch === "ling_info") {
          category = "Word";
          subcategory = "Linguistically Annotated";
        } else if (branch === "base") {
          if (dataType.includes("word")) {
            category = "Word";
            subcategory = "Base";
          } else if (dataType.includes("character_")) {
            category = "Character n-grams";
              if (dataType.includes("unigram")) subcategory = "Character Unigrams (1-grams)";
              else if (dataType.includes("bigram")) subcategory = "Character Bigrams (2-grams)";
              else if (dataType.includes("trigram")) subcategory = "Character Trigrams (3-grams)";
              else if (dataType.includes("quadgram")) subcategory = "Character Quadgrams (4-grams)";
          }
        }

        if (!category || !subcategory) return;

        if (!organized[category]) organized[category] = {};
        if (!organized[category][subcategory]) organized[category][subcategory] = {};

        versionEntries.forEach((entry) => {
          if (!organized[category][subcategory][entry.processing]) {
            organized[category][subcategory][entry.processing] = [];
          }
          organized[category][subcategory][entry.processing].push(entry);
        });
      });
    });

    // Build HTML with proper ordering
    let html = "";

    // Word section
    if (organized["Word"]) {
      html += `<div class="data-category"><h3 class="category-title">Word</h3>`;
      
      // Base first, then Linguistically Annotated
      ["Base", "Linguistically Annotated"].forEach((subcat) => {
        if (organized["Word"][subcat]) {
          html += createSubcategoryHtml(subcat, organized["Word"][subcat], lang);
        }
      });
      
      html += `</div>`;
    }

    // Character n-grams section - ordered 1,2,3,4
    if (organized["Character n-grams"]) {
      html += `<div class="data-category"><h3 class="category-title">Character n-grams</h3>`;
      
      ["Character Unigrams (1-grams)", "Character Bigrams (2-grams)", "Character Trigrams (3-grams)", "Character Quadgrams (4-grams)"].forEach((subcat) => {
        if (organized["Character n-grams"][subcat]) {
          html += createSubcategoryHtml(subcat, organized["Character n-grams"][subcat], lang);
        }
      });
      
      html += `</div>`;
    }

    return html;
  }

  function createSubcategoryHtml(subcategory, processingTypes, lang) {
    let html = `<div class="data-subcategory"><h4 class="subcategory-title">${subcategory}</h4>`;
    
    // Group raw and filtered together
    const rawFiles = processingTypes["raw"] || [];
    const filteredFiles = processingTypes["filtered"] || [];

    // Separate into uncleaned and cleaned for both raw and filtered
    const uncleanedRawFiles = rawFiles.filter(f => f.cleaned === false);
    const cleanedRawFiles = rawFiles.filter(f => f.cleaned && typeof f.cleaned === "string");
    const uncleanedFilteredFiles = filteredFiles.filter(f => f.cleaned === false);
    const cleanedFilteredFiles = filteredFiles.filter(f => f.cleaned && typeof f.cleaned === "string");

    if (rawFiles.length > 0 || filteredFiles.length > 0) {
      // Helper to get unique resource level badges with "Resource" suffix
      const getResourceBadges = (files) => {
        const levels = [...new Set(files.map(f => f.resource_level))].sort();
        const normalizeResourceLevel = (level) => (level || "").toLowerCase().replace(/ /g, "_");
        return levels
          .map(level => `<span class="resource-level-badge ${normalizeResourceLevel(level)}">${level || ""} Resource</span>`)
          .join("");
      };

      html += `<div class="processing-row">`;

      // RAW COLUMN - with uncleaned/cleaned separation
      if (rawFiles.length > 0) {
        html += `<div class="processing-column">`;
        html += `<div class="processing-header">Raw</div>`;
        
        // Uncleaned raw files
        if (uncleanedRawFiles.length > 0) {
          html += `<div class="processing-tags-line">${getResourceBadges(uncleanedRawFiles)}</div>`;
          html += getStatsHtml(lang, "raw", subcategory, uncleanedRawFiles);
          html += createPronFormatSections(uncleanedRawFiles);
        }
        
        // Divider if we have both uncleaned and cleaned
        if (uncleanedRawFiles.length > 0 && cleanedRawFiles.length > 0) {
          html += `<div style="margin: 12px 0; border-top: 1px solid rgba(139, 111, 71, 0.1);"></div>`;
        }
        
        // Cleaned raw files
        if (cleanedRawFiles.length > 0) {
          html += `<div class="processing-header cleaned-header">${cleanedRawFiles[0].cleaned}</div>`;
          html += `<div class="processing-tags-line">${getResourceBadges(cleanedRawFiles)}</div>`;
          html += getStatsHtml(lang, "raw", subcategory, cleanedRawFiles);
          html += createPronFormatSections(cleanedRawFiles);
        }
        
        html += `</div>`;
      }

      // FILTERED COLUMN - with uncleaned/cleaned separation
      if (filteredFiles.length > 0) {
        html += `<div class="processing-column">`;
        html += `<div class="processing-header">Filtered</div>`;
        
        // Unfiltered files with filter tags
        if (uncleanedFilteredFiles.length > 0) {
          const resourceBadgesHtml = getResourceBadges(uncleanedFilteredFiles);
          const filterTags = getFilterTags(uncleanedFilteredFiles);
          const filterTagsHtml = filterTags.length > 0 
            ? filterTags.map(tag => `<span class="filter-tag">${tag}</span>`).join("")
            : "";
          
          html += `<div class="processing-tags-line">${resourceBadgesHtml}${filterTagsHtml}</div>`;
          html += getStatsHtml(lang, "filtered", subcategory, uncleanedFilteredFiles);
          html += createPronFormatSections(uncleanedFilteredFiles);
        }
        
        // Divider if we have both uncleaned and cleaned
        if (uncleanedFilteredFiles.length > 0 && cleanedFilteredFiles.length > 0) {
          html += `<div style="margin: 12px 0; border-top: 1px solid rgba(139, 111, 71, 0.1);"></div>`;
        }
        
        // Cleaned filtered files
        if (cleanedFilteredFiles.length > 0) {
          html += `<div class="processing-header cleaned-header">${cleanedFilteredFiles[0].cleaned}</div>`;
          
          const resourceBadgesHtml = getResourceBadges(cleanedFilteredFiles);
          const filterTags = getFilterTags(cleanedFilteredFiles);
          const filterTagsHtml = filterTags.length > 0 
            ? filterTags.map(tag => `<span class="filter-tag">${tag}</span>`).join("")
            : "";
          
          html += `<div class="processing-tags-line">${resourceBadgesHtml}${filterTagsHtml}</div>`;
          html += getStatsHtml(lang, "filtered", subcategory, cleanedFilteredFiles);
          html += createPronFormatSections(cleanedFilteredFiles);
        }
        
        html += `</div>`;
      }

      html += `</div>`;
    }

    html += `</div>`;
    return html;
  }

  function getFilterTags(files) {
    const tags = [];
    
    // Check for spell-checked
    if (files.some(f => f.spell_checked)) {
      tags.push("Spell-checked");
    }
    
    // Check for Zipf
    const zipfValues = files.filter(f => f.zipf_min).map(f => f.zipf_min);
    if (zipfValues.length > 0) {
      tags.push(`Zipf over ${zipfValues[0]} all kept`);
    }
    
    // Only add pronunciation tag if there's actually variation in pron_format
    const hasPron = files.some(f => f.pron_format);
    const hasNoPron = files.some(f => !f.pron_format);
    if (hasPron || hasNoPron) {
      tags.push("All pronunciation information kept");
    }
    
    return tags;
  }

  function createPronFormatSections(files) {
    // Group files by pronunciation format
    const grouped = {};
    const noPron = [];

    files.forEach((file) => {
      if (file.pron_format) {
        if (!grouped[file.pron_format]) {
          grouped[file.pron_format] = [];
        }
        grouped[file.pron_format].push(file);
      } else {
        noPron.push(file);
      }
    });

    let html = "";

    // Show files without pron format first (if any)
    if (noPron.length > 0) {
      html += createFormatButtonsHtml(noPron);
    }

    // Define the order for pronunciation formats
    const pronFormatOrder = ["one_col-default", "one_col-all", "multi_col-phonology", "multi_col-dialect"];

    // Show each pronunciation format as a section in the specified order
    pronFormatOrder.forEach((pronFormat) => {
      if (grouped[pronFormat]) {
        const description = pronFormats[pronFormat] || pronFormat;
        html += `<div class="pron-section">`;
        html += `<div class="pron-header">Pronunciation format: ${description}</div>`;
        html += createFormatButtonsHtml(grouped[pronFormat]);
        html += `</div>`;
      }
    });

    return html;
  }

  function createFormatButtonsHtml(files) {
    let html = `<div class="format-buttons">`;

    const formatted = {};
    files.forEach((file) => {
      const format = file.format.toUpperCase();
      if (!formatted[format]) formatted[format] = [];
      formatted[format].push(file);
    });

    Object.entries(formatted).forEach(([format, formatFiles]) => {
      // Separate files with and without cutoff
      const withoutCutoff = formatFiles.filter(f => !f.cutoff);
      const withCutoff = formatFiles.filter(f => f.cutoff);

      // Show base file
      if (withoutCutoff.length > 0) {
        const file = withoutCutoff[0];
        const size = formatBytes(file.size_bytes);
        let buttonContent = `${format} (${size})`;
        let title = file.file;

        html += `
          <button type="button" class="download-file-btn format-btn" data-url="${file.url}" data-name="${file.file}" title="${title}">
            ${buttonContent}
          </button>
        `;
      }

      // Show cutoff file as additional button if available
      if (withCutoff.length > 0) {
        const file = withCutoff[0];
        const size = formatBytes(file.size_bytes);
        const cutoffFormatted = new Intl.NumberFormat('de-DE').format(file.cutoff);
        let buttonContent = `${format} ${cutoffFormatted} entries (${size})`;
        let title = file.file;

        html += `
          <button type="button" class="download-file-btn format-btn" data-url="${file.url}" data-name="${file.file}" title="${title}">
            ${buttonContent}
          </button>
        `;
      }
    });

    html += `</div>`;
    return html;
  }

  function getStatsHtml(lang, processing, subcategory, specificFiles) {
    // If specific files are provided, compute stats from them
    if (specificFiles && specificFiles.length > 0) {
      let statsItems = [];
      
      // Find a file with actual token/type data (skip Zipf files which have None)
      const fileWithStats = specificFiles.find(f => f.token_num !== null && f.type_num !== null);
      
      if (fileWithStats) {
        statsItems.push({ label: "Tokens", value: fileWithStats.token_num });
        statsItems.push({ label: "Types", value: fileWithStats.type_num });
      }
      
      if (statsItems.length === 0) return "";
      
      let html = `<div class="inline-stats">`;
      statsItems.forEach((item) => {
        html += `<div class="inline-stat"><span class="stat-label">${item.label}:</span> <span class="stat-number">${formatNumber(item.value)}</span></div>`;
      });
      html += `</div>`;
      return html;
    }
    
    // For non-specific files, pull from the catalog data passed in files
    // This is a fallback - we should actually pass files to all calls
    const langKey = `${normalizeLanguageName(lang.full_name)}-${lang.iso_code}`;
    const stats = statsData[langKey];
    
    if (!stats || !stats[processing]) return "";

    const data = stats[processing];
    let statsItems = [];
    
    // Check if this is for linguistically annotated files (only for Word data)
    const isLinguisticallyAnnotated = subcategory === "Linguistically Annotated";
    
    // Determine which stats to show based on subcategory
    if (subcategory === "Base" || subcategory === "Linguistically Annotated") {
      const tokenKey = isLinguisticallyAnnotated ? "word_tokens_ling" : "word_tokens";
      const typeKey = isLinguisticallyAnnotated ? "word_types_ling" : "word_types";
      if (data[tokenKey]) statsItems.push({ label: "Tokens", value: data[tokenKey] });
      if (data[typeKey]) statsItems.push({ label: "Types", value: data[typeKey] });
    } else if (subcategory === "Character Unigrams (1-grams)") {
      if (data.char_unigrams_tokens) statsItems.push({ label: "Tokens", value: data.char_unigrams_tokens });
      if (data.char_unigrams_types) statsItems.push({ label: "Types", value: data.char_unigrams_types });
    } else if (subcategory === "Character Bigrams (2-grams)") {
      if (data.char_bigrams_tokens) statsItems.push({ label: "Tokens", value: data.char_bigrams_tokens });
      if (data.char_bigrams_types) statsItems.push({ label: "Types", value: data.char_bigrams_types });
    } else if (subcategory === "Character Trigrams (3-grams)") {
      if (data.char_trigrams_tokens) statsItems.push({ label: "Tokens", value: data.char_trigrams_tokens });
      if (data.char_trigrams_types) statsItems.push({ label: "Types", value: data.char_trigrams_types });
    } else if (subcategory === "Character Quadgrams (4-grams)") {
      if (data.char_quadgrams_tokens) statsItems.push({ label: "Tokens", value: data.char_quadgrams_tokens });
      if (data.char_quadgrams_types) statsItems.push({ label: "Types", value: data.char_quadgrams_types });
    }

    if (statsItems.length === 0) return "";

    let html = `<div class="inline-stats">`;
    statsItems.forEach((item) => {
      html += `<div class="inline-stat"><span class="stat-label">${item.label}:</span> <span class="stat-number">${formatNumber(item.value)}</span></div>`;
    });
    html += `</div>`;
    
    return html;
  }

  function downloadFile(url, name) {
    const list = `${name}\n${url}`;
    const textBlob = new Blob([list], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(textBlob);
    link.download = `FILMS-download-${name.replace(/\.[^.]+$/, "")}.txt`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function renderFileTable() {
    const searchTerm = (document.getElementById("files-search")?.value || "").toLowerCase();
    
    // Get selected languages from checkboxes
    const selectedLanguages = Array.from(document.querySelectorAll(".language-checkbox:checked")).map(cb => cb.value);
    
    const filterDataType = document.getElementById("filter-data-type")?.value || "";
    const filterProcessing = document.getElementById("filter-processing")?.value || "";
    const filterFormat = document.getElementById("filter-format")?.value || "";
    const filterVersion = document.getElementById("filter-version")?.value || "";
    
    // Get selected resource levels from checkboxes
    const selectedResourceLevels = Array.from(document.querySelectorAll(".resource-level-checkbox:checked")).map(cb => cb.value);
    
    const filterPron = document.getElementById("filter-pron")?.value || "";
    const filterAnnotated = document.getElementById("filter-annotated")?.value || "";
    const filterSpellChecked = document.getElementById("filter-spell-checked")?.value || "";
    
    // Filter files based on all criteria
    const filteredFiles = allFiles.filter((file) => {
      const matchSearch = searchTerm === "" || 
        `${file.language} ${file.iso_code} ${file.file} ${file.data_type}`.toLowerCase().includes(searchTerm);
      
      const matchLanguage = selectedLanguages.length === 0 || selectedLanguages.includes(file.iso_code);
      const matchDataType = filterDataType === "" || file.data_type === filterDataType;
      const matchProcessing = filterProcessing === "" || file.processing === filterProcessing;
      const matchFormat = filterFormat === "" || file.format === filterFormat;
      const matchVersion = filterVersion === "" || file.version === filterVersion;
      
      const normalizedResourceLevel = (file.resource_level || "").toLowerCase().replace(/ /g, "_");
      const matchResourceLevel = selectedResourceLevels.length === 0 || selectedResourceLevels.includes(normalizedResourceLevel);
      
      let matchPron = filterPron === "";
      if (filterPron === "with_pron") matchPron = file.pron_format !== null;
      if (filterPron === "without_pron") matchPron = file.pron_format === null;
      
      let matchAnnotated = filterAnnotated === "";
      if (filterAnnotated === "yes") matchAnnotated = file.branch === "ling_info";
      if (filterAnnotated === "no") matchAnnotated = file.branch !== "ling_info";
      
      let matchSpellChecked = filterSpellChecked === "";
      if (filterSpellChecked === "yes") matchSpellChecked = file.spell_checked === true;
      if (filterSpellChecked === "no") matchSpellChecked = file.spell_checked !== true;
      
      return matchSearch && matchLanguage && matchDataType && matchProcessing && matchFormat && matchVersion && matchResourceLevel && matchPron && matchAnnotated && matchSpellChecked;
    });

    if (filteredFiles.length === 0) {
      filesTbody.innerHTML = `<tr><td colspan="11" style="text-align: center; padding: 2rem; color: var(--muted);">No files match your filters.</td></tr>`;
      return;
    }

    filesTbody.innerHTML = filteredFiles
      .map((file) => `
        <tr>
          <td style="width: 30px;">
            <input type="checkbox" class="file-checkbox" data-file-id="${file.file}" style="cursor: pointer;" ${selectedFiles.has(file.file) ? 'checked' : ''}>
          </td>
          <td><strong>${file.language}</strong><br><small>${file.iso_code}</small></td>
          <td>${file.version || ""}</td>
          <td><code style="font-size: 0.85em; word-break: break-word;">${file.file}</code></td>
          <td>${(file.data_type || "").replace(/_/g, " ")}</td>
          <td>${file.processing || ""}</td>
          <td>${(file.format || "").toUpperCase()}</td>
          <td>${file.branch === "ling_info" ? "Yes" : "No"}</td>
          <td>${file.resource_level || ""}</td>
          <td>${formatBytes(file.size_bytes)}</td>
          <td><a href="${file.url}" target="_blank" style="font-size: 12px; white-space: nowrap;">Direct link ⬈</a></td>
        </tr>
      `)
      .join("");
    
    // Add checkbox event listeners
    document.querySelectorAll(".file-checkbox").forEach((checkbox) => {
      checkbox.addEventListener("change", (e) => {
        const fileId = e.target.dataset.fileId;
        if (e.target.checked) {
          selectedFiles.add(fileId);
        } else {
          selectedFiles.delete(fileId);
        }
        updateSelectionCount();
      });
    });
    
    // Update select-all checkbox state
    const selectAllHeader = document.getElementById("select-all-header");
    const allChecked = filteredFiles.every(f => selectedFiles.has(f.file));
    const someChecked = filteredFiles.some(f => selectedFiles.has(f.file));
    selectAllHeader.checked = allChecked;
    selectAllHeader.indeterminate = someChecked && !allChecked;
  }

  function updateSelectionCount() {
    const count = selectedFiles.size;
    const countEl = document.getElementById("selection-count");
    if (countEl) {
      countEl.textContent = `${count} selected`;
    }
  }

  function populateFilterOptions() {
    // Build language mapping (iso_code -> full_name)
    const languageMap = {};
    allFiles.forEach(f => {
      if (!languageMap[f.iso_code]) {
        languageMap[f.iso_code] = f.language;
      }
    });
    
    const languages = [...new Set(allFiles.map(f => f.iso_code))];
    
    // Sort languages by their full names instead of ISO codes
    const languagesSortedByName = languages.sort((a, b) => {
      return languageMap[a].localeCompare(languageMap[b]);
    });
    
    const dataTypes = [...new Set(allFiles.map(f => f.data_type))].sort();
    const processing = [...new Set(allFiles.map(f => f.processing))].sort();
    const formats = [...new Set(allFiles.map(f => f.format))].sort();
    const versions = [...new Set(allFiles.map(f => f.version))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    const resourceLevels = [...new Set(allFiles.map(f => (f.resource_level || "").toLowerCase().replace(/ /g, "_")))].sort();

    // Specialized populateSelect for languages with checkboxes
    const populateLanguageCheckboxes = (checkboxContainerId, isoCodeList) => {
      const container = document.getElementById(checkboxContainerId);
      if (!container) return;
      container.innerHTML = "";
      isoCodeList.forEach(isoCode => {
        const label = document.createElement("label");
        label.style.cssText = "display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px;";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = isoCode;
        checkbox.className = "language-checkbox";
        const span = document.createElement("span");
        span.textContent = `${languageMap[isoCode]} (${isoCode})`;
        label.appendChild(checkbox);
        label.appendChild(span);
        container.appendChild(label);
      });
    };

    // Specialized populateSelect for formats (uppercase)
    const populateFormatSelect = (selectId, formatList) => {
      const select = document.getElementById(selectId);
      if (!select) return;
      const existing = select.querySelectorAll("option:not(:first-child)");
      existing.forEach(opt => opt.remove());
      formatList.forEach(fmt => {
        const option = document.createElement("option");
        option.value = fmt;
        option.textContent = fmt.toUpperCase();
        select.appendChild(option);
      });
    };

    // Generic populateSelect for other dropdowns
    const populateSelect = (selectId, options) => {
      const select = document.getElementById(selectId);
      if (!select) return;
      const existing = select.querySelectorAll("option:not(:first-child)");
      existing.forEach(opt => opt.remove());
      options.forEach(opt => {
        const option = document.createElement("option");
        option.value = opt;
        option.textContent = opt.replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
        select.appendChild(option);
      });
    };

    populateLanguageCheckboxes("filter-language-checkboxes", languagesSortedByName);
    populateSelect("filter-data-type", dataTypes);
    populateSelect("filter-processing", processing);
    populateFormatSelect("filter-format", formats);
    populateSelect("filter-version", versions);
  }

  function setupEventListeners() {
    languageSearch.addEventListener("input", renderLanguageCards);
    filterResource.addEventListener("change", renderLanguageCards);
    
    // Add search listener for files table
    const filesSearch = document.getElementById("files-search");
    if (filesSearch) {
      filesSearch.addEventListener("input", renderFileTable);
    }
    
    // Add filter listeners for dropdowns
    const filterIds = ["filter-data-type", "filter-processing", "filter-format", "filter-version", "filter-pron", "filter-annotated", "filter-spell-checked"];
    filterIds.forEach(id => {
      const element = document.getElementById(id);
      if (element) {
        element.addEventListener("change", renderFileTable);
      }
    });
    
    // Add listeners for language checkboxes
    document.addEventListener("change", (e) => {
      if (e.target.classList.contains("language-checkbox") || e.target.classList.contains("resource-level-checkbox")) {
        renderFileTable();
      }
    });
    
    // Toggle filters button
    const toggleFiltersBtn = document.getElementById("toggle-filters-btn");
    const filtersPanel = document.getElementById("filters-panel");
    if (toggleFiltersBtn && filtersPanel) {
      toggleFiltersBtn.addEventListener("click", () => {
        const isHidden = filtersPanel.style.display === "none";
        filtersPanel.style.display = isHidden ? "grid" : "none";
        toggleFiltersBtn.textContent = isHidden ? "Hide Filters" : "Show Filters";
      });
    }
    
    // Select all checkbox
    const selectAllHeader = document.getElementById("select-all-header");
    if (selectAllHeader) {
      selectAllHeader.addEventListener("change", () => {
        const checkboxes = document.querySelectorAll(".file-checkbox");
        if (selectAllHeader.checked) {
          checkboxes.forEach(cb => {
            cb.checked = true;
            selectedFiles.add(cb.dataset.fileId);
          });
        } else {
          checkboxes.forEach(cb => {
            cb.checked = false;
            selectedFiles.delete(cb.dataset.fileId);
          });
        }
        updateSelectionCount();
      });
    }
    
    const selectAllFiles = document.getElementById("select-all-files");
    if (selectAllFiles) {
      selectAllFiles.addEventListener("change", () => {
        const checkboxes = document.querySelectorAll(".file-checkbox");
        if (selectAllFiles.checked) {
          checkboxes.forEach(cb => {
            cb.checked = true;
            selectedFiles.add(cb.dataset.fileId);
          });
        } else {
          checkboxes.forEach(cb => {
            cb.checked = false;
            selectedFiles.delete(cb.dataset.fileId);
          });
        }
        updateSelectionCount();
      });
    }
    
    // Add download links button listener
    const downloadLinksBtn = document.getElementById("download-links-btn");
    if (downloadLinksBtn) {
      downloadLinksBtn.addEventListener("click", () => {
        if (selectedFiles.size === 0) {
          alert("Please select at least one file to download.");
          return;
        }

        // Get selected files
        const filesToDownload = allFiles.filter(f => selectedFiles.has(f.file));

        // Generate text file with links
        const links = filesToDownload
          .map((file) => `${file.file}\n${file.url}`)
          .join("\n\n");
        
        const header = `FILMS Dataset - Download Links\nGenerated: ${new Date().toISOString()}\nTotal files: ${filesToDownload.length}\n\n`;
        const content = header + links;
        
        const blob = new Blob([content], { type: "text/plain" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `FILMS-links-${new Date().toISOString().split("T")[0]}.txt`;
        link.click();
        URL.revokeObjectURL(link.href);
      });
    }
  }

  // Load catalog when page loads
  if (document.getElementById("language-cards-container")) {
    loadCatalog();
  }

  // Citation Loader
  async function loadCitations() {
    try {
      // Load APA file
      const apaResponse = await fetch(createAssetUrl("assets/citations/psyarxiv-rvmzk.apa.txt"));
      const apaText = await apaResponse.text();

      // Load BIB file
      const bibResponse = await fetch(createAssetUrl("assets/citations/psyarxiv-rvmzk.bib"));
      const bibText = await bibResponse.text();

      // Load RIS file
      const risResponse = await fetch(createAssetUrl("assets/citations/psyarxiv-rvmzk.ris"));
      const risText = await risResponse.text();

      // Update APA citation panel
      const apaCitationElement = document.getElementById("citation-text-apa");
      if (apaCitationElement) {
        apaCitationElement.textContent = apaText;
      }

      // Update BibTeX citation panel
      const bibtexCitationElement = document.getElementById("citation-text-bibtex");
      if (bibtexCitationElement) {
        bibtexCitationElement.textContent = bibText;
      }

      // Update RIS citation panel
      const risCitationElement = document.getElementById("citation-text-ris");
      if (risCitationElement) {
        risCitationElement.textContent = risText;
      }
    } catch (error) {
      console.error("Error loading citations:", error);
    }
  }

  // Load citations when page loads
  if (document.getElementById("citation-text-apa") || document.getElementById("citation-text-bibtex") || document.getElementById("citation-text-ris")) {
    loadCitations();
  }

  // Statistics Visualization
  let statsChart = null;
  const rawStatsData = {};
  const filteredStatsData = {};
  let selectedLanguages = new Set();

  // Site color palette
  const siteColors = {
    green: "rgba(107, 84, 53, 0.8)",      // --green-dark
    gold: "rgba(212, 165, 116, 0.8)",     // --gold
    ink: "rgba(61, 40, 23, 0.8)",         // --ink
    muted: "rgba(139, 115, 85, 0.6)"      // --muted
  };

  async function loadStatsVisualization() {
    try {
      // Load raw stats
      const rawResponse = await fetch(createAssetUrl("assets/tsv/raw_stats_v2.tsv"));
      const rawText = await rawResponse.text();
      parseStatsData(rawText, rawStatsData);

      // Load filtered stats
      const filteredResponse = await fetch(createAssetUrl("assets/tsv/filtered_stats_v2.tsv"));
      const filteredText = await filteredResponse.text();
      parseStatsData(filteredText, filteredStatsData);

      // Populate language checkboxes with all languages pre-selected
      const languages = Object.keys(rawStatsData).sort();
      selectedLanguages = new Set(languages);
      populateLanguageCheckboxes(languages);

      // Setup event listeners
      const checkboxes = document.querySelectorAll(".language-checkbox");
      checkboxes.forEach(cb => {
        cb.addEventListener("change", (e) => {
          if (e.target.checked) {
            selectedLanguages.add(e.target.value);
          } else {
            selectedLanguages.delete(e.target.value);
          }
          updateChart();
        });
      });

      document.getElementById("data-type-select")?.addEventListener("change", updateChart);
      document.getElementById("display-select")?.addEventListener("change", updateChart);
      document.getElementById("metric-select")?.addEventListener("change", updateChart);

      // Initial chart draw
      updateChart();
    } catch (error) {
      console.error("Error loading stats:", error);
      const info = document.getElementById("chart-info");
      if (info) info.textContent = "Error loading statistics data.";
    }
  }

  function populateLanguageCheckboxes(languages) {
    const container = document.getElementById("language-checkboxes");
    if (!container) return;

    container.innerHTML = "";
    languages.forEach(lang => {
      const label = document.createElement("label");
      label.style.cssText = "display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px;";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = lang;
      checkbox.className = "language-checkbox";
      checkbox.checked = true;

      const span = document.createElement("span");
      span.textContent = lang.replace(/-/g, " ").replace(/\b\w/g, l => l.toUpperCase());

      label.appendChild(checkbox);
      label.appendChild(span);
      container.appendChild(label);
    });
  }

  function parseStatsData(tsvData, outputObj) {
    const lines = tsvData.trim().split("\n");
    const headers = lines[0].split("\t");

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split("\t");
      const language = values[0];

      outputObj[language] = {};
      headers.forEach((header, idx) => {
        const value = values[idx];
        outputObj[language][header] = isNaN(value) ? value : (value === "" ? null : parseInt(value, 10));
      });
    }
  }

  function getMetricsForType(metric, language, statsObj) {
    const data = statsObj[language];
    if (!data) return { tokens: 0, types: 0 };

    const metricMap = {
      "word": {
        tokens: "Word token number",
        types: "Word type number"
      },
      "char-unigram": {
        tokens: "Character unigram token number",
        types: "Character unigram type number"
      },
      "char-bigram": {
        tokens: "Character bigram token number",
        types: "Character bigram type number"
      },
      "char-trigram": {
        tokens: "Character trigram token number",
        types: "Character trigram type number"
      },
      "char-quadgram": {
        tokens: "Character quadgram token number",
        types: "Character quadgram type number"
      }
    };

    const mapping = metricMap[metric];
    if (!mapping) return { tokens: 0, types: 0 };

    return {
      tokens: data[mapping.tokens] || 0,
      types: data[mapping.types] || 0
    };
  }

  function updateChart() {
    const dataTypeSelect = document.getElementById("data-type-select");
    const displaySelect = document.getElementById("display-select");
    const metricSelect = document.getElementById("metric-select");
    const canvas = document.getElementById("stats-chart");
    const info = document.getElementById("chart-info");

    if (!dataTypeSelect || !displaySelect || !metricSelect || !canvas) return;
    if (selectedLanguages.size === 0) {
      if (info) info.textContent = "Select at least one language to view statistics.";
      return;
    }

    const dataType = dataTypeSelect.value;
    const display = displaySelect.value;
    const metric = metricSelect.value;

    const metricLabels = {
      "word": "Word",
      "char-unigram": "Character Unigrams",
      "char-bigram": "Character Bigrams",
      "char-trigram": "Character Trigrams",
      "char-quadgram": "Character Quadgrams"
    };

    const ctx = canvas.getContext("2d");

    if (statsChart) {
      statsChart.destroy();
    }

    // Sort selected languages for consistent display
    const languages = Array.from(selectedLanguages).sort();
    const languageLabels = languages.map(lang => lang.replace(/-/g, " ").replace(/\b\w/g, l => l.toUpperCase()));

    let chartData = {
      labels: languageLabels,
      datasets: []
    };

    // Helper to get all metrics for languages
    const getLanguageMetrics = (statsObj) => {
      return languages.map(lang => {
        const metrics = getMetricsForType(metric, lang, statsObj);
        return metrics;
      });
    };

    // Build datasets based on display and dataType options
    if (display === "tokens") {
      if (dataType === "filtered") {
        const metrics = getLanguageMetrics(filteredStatsData);
        chartData.datasets.push({
          label: "Filtered",
          data: metrics.map(m => m.tokens),
          backgroundColor: siteColors.green,
          borderColor: siteColors.green,
          borderWidth: 1
        });
      } else if (dataType === "raw") {
        const metrics = getLanguageMetrics(rawStatsData);
        chartData.datasets.push({
          label: "Raw",
          data: metrics.map(m => m.tokens),
          backgroundColor: siteColors.gold,
          borderColor: siteColors.gold,
          borderWidth: 1
        });
      } else {
        // compare
        const rawMetrics = getLanguageMetrics(rawStatsData);
        const filteredMetrics = getLanguageMetrics(filteredStatsData);
        chartData.datasets.push({
          label: "Raw",
          data: rawMetrics.map(m => m.tokens),
          backgroundColor: siteColors.gold,
          borderColor: siteColors.gold,
          borderWidth: 1
        });
        chartData.datasets.push({
          label: "Filtered",
          data: filteredMetrics.map(m => m.tokens),
          backgroundColor: siteColors.green,
          borderColor: siteColors.green,
          borderWidth: 1
        });
      }
    } else if (display === "types") {
      if (dataType === "filtered") {
        const metrics = getLanguageMetrics(filteredStatsData);
        chartData.datasets.push({
          label: "Filtered",
          data: metrics.map(m => m.types),
          backgroundColor: siteColors.green,
          borderColor: siteColors.green,
          borderWidth: 1
        });
      } else if (dataType === "raw") {
        const metrics = getLanguageMetrics(rawStatsData);
        chartData.datasets.push({
          label: "Raw",
          data: metrics.map(m => m.types),
          backgroundColor: siteColors.gold,
          borderColor: siteColors.gold,
          borderWidth: 1
        });
      } else {
        // compare
        const rawMetrics = getLanguageMetrics(rawStatsData);
        const filteredMetrics = getLanguageMetrics(filteredStatsData);
        chartData.datasets.push({
          label: "Raw",
          data: rawMetrics.map(m => m.types),
          backgroundColor: siteColors.gold,
          borderColor: siteColors.gold,
          borderWidth: 1
        });
        chartData.datasets.push({
          label: "Filtered",
          data: filteredMetrics.map(m => m.types),
          backgroundColor: siteColors.green,
          borderColor: siteColors.green,
          borderWidth: 1
        });
      }
    } else {
      // both: tokens vs types - need to restructure labels
      // For "both", we show each language with two bars (tokens and types)
      const colorTokens = siteColors.green;
      const colorTypes = siteColors.muted;

      if (dataType === "filtered") {
        const metrics = getLanguageMetrics(filteredStatsData);
        chartData.datasets.push({
          label: "Tokens",
          data: metrics.map(m => m.tokens),
          backgroundColor: colorTokens,
          borderColor: colorTokens,
          borderWidth: 1
        });
        chartData.datasets.push({
          label: "Types",
          data: metrics.map(m => m.types),
          backgroundColor: colorTypes,
          borderColor: colorTypes,
          borderWidth: 1
        });
      } else if (dataType === "raw") {
        const metrics = getLanguageMetrics(rawStatsData);
        chartData.datasets.push({
          label: "Tokens",
          data: metrics.map(m => m.tokens),
          backgroundColor: colorTokens,
          borderColor: colorTokens,
          borderWidth: 1
        });
        chartData.datasets.push({
          label: "Types",
          data: metrics.map(m => m.types),
          backgroundColor: colorTypes,
          borderColor: colorTypes,
          borderWidth: 1
        });
      } else {
        // compare: raw tokens, raw types, filtered tokens, filtered types
        const rawMetrics = getLanguageMetrics(rawStatsData);
        const filteredMetrics = getLanguageMetrics(filteredStatsData);
        chartData.datasets.push({
          label: "Raw Tokens",
          data: rawMetrics.map(m => m.tokens),
          backgroundColor: siteColors.gold,
          borderColor: siteColors.gold,
          borderWidth: 1
        });
        chartData.datasets.push({
          label: "Raw Types",
          data: rawMetrics.map(m => m.types),
          backgroundColor: "rgba(212, 165, 116, 0.4)",
          borderColor: siteColors.gold,
          borderWidth: 1
        });
        chartData.datasets.push({
          label: "Filtered Tokens",
          data: filteredMetrics.map(m => m.tokens),
          backgroundColor: siteColors.green,
          borderColor: siteColors.green,
          borderWidth: 1
        });
        chartData.datasets.push({
          label: "Filtered Types",
          data: filteredMetrics.map(m => m.types),
          backgroundColor: "rgba(107, 84, 53, 0.4)",
          borderColor: siteColors.green,
          borderWidth: 1
        });
      }
    }

    statsChart = new Chart(ctx, {
      type: "bar",
      data: chartData,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: true,
            position: "top",
            labels: {
              color: siteColors.ink,
              font: { size: 12, weight: "600" }
            }
          },
          title: {
            display: true,
            text: `${metricLabels[metric]} Statistics (${languages.length} ${languages.length === 1 ? "language" : "languages"})`,
            color: siteColors.ink,
            font: { size: 14, weight: "600" }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              color: siteColors.muted,
              callback: function(value) {
                if (typeof value === "number") {
                  return value.toLocaleString();
                }
                return value;
              }
            },
            grid: {
              color: "rgba(139, 115, 85, 0.1)"
            }
          },
          x: {
            ticks: {
              color: siteColors.muted,
              maxRotation: 90,
              minRotation: 0,
              font: { size: 11 }
            },
            grid: {
              display: false
            }
          }
        }
      }
    });

    // Update info text - show statistics for each language
    if (info) {
      let infoText = `${languages.length} language(s) selected`;
      if (languages.length <= 5) {
        const rawMetrics = getLanguageMetrics(rawStatsData);
        const filteredMetrics = getLanguageMetrics(filteredStatsData);
        const summaries = languages.map((lang, idx) => {
          return `${lang}: ${filteredMetrics[idx].tokens.toLocaleString()} tokens, ${filteredMetrics[idx].types.toLocaleString()} types`;
        });
        infoText = summaries.join(" | ");
      }
      info.textContent = infoText;
    }
  }

  // Load stats visualization on index page
  if (document.getElementById("language-checkboxes")) {
    loadStatsVisualization();
  }
})();

