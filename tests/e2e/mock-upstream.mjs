import http from "node:http";

const PORT = Number(process.env.MOCK_UPSTREAM_PORT || 4100);

const PLACES_CATALOG = {
  "ChIJO_PkYRozGQ0R0DaQ5L3rAAQ": {
    id: "ChIJO_PkYRozGQ0R0DaQ5L3rAAQ",
    displayName: { text: "Lisbon, Portugal" },
    formattedAddress: "Lisbon, Portugal",
    location: { latitude: 38.7223, longitude: -9.1393 },
    primaryType: "locality",
    primaryTypeDisplayName: { text: "City" },
    googleMapsUri: "https://maps.google.com/?q=Lisbon",
  },
  "lisbon-belem-tower": {
    id: "lisbon-belem-tower",
    displayName: { text: "Belém Tower" },
    formattedAddress: "Av. Brasília, 1400-038 Lisboa, Portugal",
    location: { latitude: 38.6916, longitude: -9.216 },
    rating: 4.6,
    userRatingCount: 41200,
    regularOpeningHours: {
      weekdayDescriptions: ["Tuesday: 10:00 AM – 5:30 PM", "Wednesday: 10:00 AM – 5:30 PM"],
    },
    primaryType: "tourist_attraction",
    primaryTypeDisplayName: { text: "Historical Landmark" },
    priceLevel: "PRICE_LEVEL_MODERATE",
    googleMapsUri: "https://maps.google.com/?cid=101",
  },
  "lisbon-jeronimos": {
    id: "lisbon-jeronimos",
    displayName: { text: "Jerónimos Monastery" },
    formattedAddress: "Praça do Império 1400-206 Lisboa, Portugal",
    location: { latitude: 38.6979, longitude: -9.2067 },
    rating: 4.7,
    userRatingCount: 58300,
    regularOpeningHours: {
      weekdayDescriptions: ["Tuesday: 09:30 AM – 6:00 PM"],
    },
    primaryType: "tourist_attraction",
    primaryTypeDisplayName: { text: "Monument" },
    priceLevel: "PRICE_LEVEL_MODERATE",
    googleMapsUri: "https://maps.google.com/?cid=102",
  },
  "lisbon-alfama-tile": {
    id: "lisbon-alfama-tile",
    displayName: { text: "National Tile Museum" },
    formattedAddress: "R. Me. Deus 4, 1900-312 Lisboa, Portugal",
    location: { latitude: 38.7248, longitude: -9.1136 },
    rating: 4.6,
    userRatingCount: 14100,
    regularOpeningHours: {
      weekdayDescriptions: ["Tuesday: 10:00 AM – 6:00 PM"],
    },
    primaryType: "museum",
    primaryTypeDisplayName: { text: "Museum" },
    priceLevel: "PRICE_LEVEL_INEXPENSIVE",
    googleMapsUri: "https://maps.google.com/?cid=103",
  },
  "lisbon-timeout-market": {
    id: "lisbon-timeout-market",
    displayName: { text: "Time Out Market Lisboa" },
    formattedAddress: "Av. 24 de Julho 49, 1200-479 Lisboa, Portugal",
    location: { latitude: 38.707, longitude: -9.1459 },
    rating: 4.5,
    userRatingCount: 72000,
    regularOpeningHours: {
      weekdayDescriptions: ["Monday: 10:00 AM – 12:00 AM"],
    },
    primaryType: "restaurant",
    primaryTypeDisplayName: { text: "Food Hall" },
    priceLevel: "PRICE_LEVEL_MODERATE",
    googleMapsUri: "https://maps.google.com/?cid=104",
  },
  "lisbon-taberna-rua": {
    id: "lisbon-taberna-rua",
    displayName: { text: "Taberna da Rua das Flores" },
    formattedAddress: "Rua das Flores 103, 1200-194 Lisboa, Portugal",
    location: { latitude: 38.7105, longitude: -9.1436 },
    rating: 4.7,
    userRatingCount: 3900,
    regularOpeningHours: {
      weekdayDescriptions: ["Tuesday: 12:00 PM – 11:00 PM"],
    },
    primaryType: "restaurant",
    primaryTypeDisplayName: { text: "Portuguese Restaurant" },
    priceLevel: "PRICE_LEVEL_MODERATE",
    googleMapsUri: "https://maps.google.com/?cid=105",
  },
};

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = req.url || "/";
  res.setHeader("Content-Type", "application/json");

  if (url.startsWith("/google/v1/places:autocomplete") && req.method === "POST") {
    const body = await readBody(req);
    const input = String(body.input || "").toLowerCase();
    const suggestions = input.includes("lis")
      ? [
          {
            placePrediction: {
              placeId: "ChIJO_PkYRozGQ0R0DaQ5L3rAAQ",
              text: { text: "Lisbon, Portugal" },
              structuredFormat: {
                mainText: { text: "Lisbon" },
                secondaryText: { text: "Portugal" },
              },
            },
          },
        ]
      : [];
    res.end(JSON.stringify({ suggestions }));
    return;
  }

  if (url.startsWith("/google/v1/places:searchText") && req.method === "POST") {
    const body = await readBody(req);
    const isRest = body.includedType === "restaurant";
    const places = isRest
      ? [PLACES_CATALOG["lisbon-timeout-market"], PLACES_CATALOG["lisbon-taberna-rua"]]
      : [
          PLACES_CATALOG["lisbon-belem-tower"],
          PLACES_CATALOG["lisbon-jeronimos"],
          PLACES_CATALOG["lisbon-alfama-tile"],
        ];
    res.end(JSON.stringify({ places }));
    return;
  }

  if (url.startsWith("/google/v1/places/") && req.method === "GET") {
    const placeId = decodeURIComponent(url.replace("/google/v1/places/", "").split("?")[0]);
    const match = PLACES_CATALOG[placeId] || PLACES_CATALOG["ChIJO_PkYRozGQ0R0DaQ5L3rAAQ"];
    res.end(JSON.stringify(match));
    return;
  }

  if (url.startsWith("/google/directions/v2:computeRoutes") && req.method === "POST") {
    res.end(
      JSON.stringify({
        routes: [{ duration: "960s", distanceMeters: 4200 }],
      })
    );
    return;
  }

  if (url.endsWith("/chat/completions") && req.method === "POST") {
    const body = await readBody(req);
    const schemaName = body?.response_format?.json_schema?.name;

    let payload;
    if (schemaName === "travelmate_day_regeneration") {
      payload = {
        day: {
          dayNumber: 1,
          title: "Regenerated Tile Heritage & Chiado",
          summary: "Replaced Day 1 prioritizing tiles and quiet historic lanes.",
          practicalTip: "Arrive before noon at the National Tile Museum.",
          activities: [
            {
              period: "MORNING",
              category: "ATTRACTION",
              placeId: "lisbon-alfama-tile",
              title: "National Tile Museum",
              description: "Explore five centuries of azulejo ceramic art.",
              startTime: "10:00",
              endTime: "12:00",
              durationMinutes: 120,
              estimatedCost: 16,
              costBasis: "Estimated entry for 2",
              cuisineType: null,
            },
            {
              period: "AFTERNOON",
              category: "RESTAURANT",
              placeId: "lisbon-taberna-rua",
              title: "Taberna da Rua das Flores",
              description: "Seasonal Portuguese tasting plates.",
              startTime: "13:00",
              endTime: "14:30",
              durationMinutes: 90,
              estimatedCost: 58,
              costBasis: "Estimated lunch for 2",
              cuisineType: "Portuguese",
            },
          ],
        },
        warnings: [],
      };
    } else if (schemaName === "travelmate_assistant_reply") {
      payload = {
        answer:
          "Start with Belém Tower or the National Tile Museum in the morning before midday sun and peak lines.",
        verifiedFactsReferenced: [
          "Belém Tower (Av. Brasília, 1400-038 Lisboa, Portugal)",
          "Time Out Market Lisboa scheduled for lunch",
        ],
        estimatesOrSuggestions: [
          "Consider using public tram/metro passes to keep local transport costs moderate.",
        ],
        uncertainties: [
          "Real-time ticket availability and restaurant menu prices are not retrieved.",
        ],
      };
    } else {
      payload = {
        tripTitle: "Lisbon Coastal & Cultural Journey",
        overviewDescription: "Two-day balanced heritage and food itinerary in Lisbon.",
        days: [
          {
            dayNumber: 1,
            title: "Belém Waterfront & Market Lunch",
            summary: "Explore Belém landmarks and riverside dining.",
            practicalTip: "Take Tram 15E early from Praça da Figueira.",
            activities: [
              {
                period: "MORNING",
                category: "ATTRACTION",
                placeId: "lisbon-belem-tower",
                title: "Belém Tower",
                description: "Explore the 16th-century Tagus riverside fortress.",
                startTime: "10:00",
                endTime: "11:30",
                durationMinutes: 90,
                estimatedCost: 18,
                costBasis: "Estimated monument tickets for 2",
                cuisineType: null,
              },
              {
                period: "AFTERNOON",
                category: "RESTAURANT",
                placeId: "lisbon-timeout-market",
                title: "Time Out Market Lisboa",
                description: "Sample local Portuguese dishes from regional chefs.",
                startTime: "12:30",
                endTime: "14:00",
                durationMinutes: 90,
                estimatedCost: 48,
                costBasis: "Estimated lunch for 2",
                cuisineType: "Portuguese",
              },
            ],
          },
          {
            dayNumber: 2,
            title: "Historic Monastery & Chiado",
            summary: "Day 2 heritage walk and classic dining.",
            practicalTip: "Wear comfortable walking shoes on limestone cobbles.",
            activities: [
              {
                period: "MORNING",
                category: "ATTRACTION",
                placeId: "lisbon-jeronimos",
                title: "Jerónimos Monastery",
                description: "Visit the Manueline cloister and nave.",
                startTime: "09:30",
                endTime: "11:30",
                durationMinutes: 120,
                estimatedCost: 24,
                costBasis: "Estimated entry for 2",
                cuisineType: null,
              },
              {
                period: "EVENING",
                category: "RESTAURANT",
                placeId: "lisbon-taberna-rua",
                title: "Taberna da Rua das Flores",
                description: "Evening Portuguese dinner in Chiado.",
                startTime: "19:00",
                endTime: "20:30",
                durationMinutes: 90,
                estimatedCost: 65,
                costBasis: "Estimated dinner for 2",
                cuisineType: "Portuguese",
              },
            ],
          },
        ],
        expenses: [
          { category: "ACCOMMODATION", estimatedAmount: 340, notes: "2 nights mid-range estimate" },
          { category: "FOOD", estimatedAmount: 190, notes: "Daily meals estimate for 2" },
          { category: "LOCAL_TRANSPORT", estimatedAmount: 45, notes: "Metro and tram pass estimate" },
          { category: "ACTIVITIES", estimatedAmount: 65, notes: "Monument entry estimates" },
          { category: "SHOPPING", estimatedAmount: 60, notes: "Optional souvenirs estimate" },
          { category: "MISCELLANEOUS", estimatedAmount: 50, notes: "Contingency buffer" },
        ],
        practicalTips: [
          "Validate Viva Viagem transit cards upon boarding.",
          "Reserve popular monuments ahead during peak seasons.",
        ],
        excludedExpenses: ["Flights to Lisbon Humberto Delgado Airport", "Travel insurance"],
      };
    }

    res.end(
      JSON.stringify({
        id: "chatcmpl-e2e-mock",
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "gpt-4o-mini",
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: JSON.stringify(payload),
              refusal: null,
            },
            finish_reason: "stop",
          },
        ],
      })
    );
    return;
  }

  res.statusCode = 404;
  res.end(JSON.stringify({ error: "Not mocked" }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`E2E Mock Upstream listening on http://127.0.0.1:${PORT}`);
});
