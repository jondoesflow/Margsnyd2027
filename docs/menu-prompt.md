# Turning a restaurant's menu into menu JSON with the Claude app

Menus are converted in the Claude app (your normal Claude subscription), not through the Claude API. Nothing in the platform calls an AI service, so there is no API key and no per-menu cost.

## Steps (10 to 20 minutes)

1. Open a new chat in the Claude app and attach the restaurant's menu: a PDF, a photo, or a screenshot of the menu page on their website. One file per chat works best.
2. Paste the prompt below, as it is.
3. Claude replies with one JSON block and, under it, a short list of anything it wasn't sure about. Check each item on that list against the menu.
4. Copy the JSON into the menu box on `/admin`, press **Check menu** and fix anything it reports.
5. Open the public page and read every price against the original menu. Prices and dietary symbols are the two things that matter most.
6. Press **Send to manager for approval**. The manager checks it too before it can be used.

For a menu update, attach the new menu and also paste the current JSON (the **Live** button on `/admin` loads it), then ask Claude to update it. Keeping the same dish names keeps the ids stable.

## The prompt

```text
Convert the attached restaurant menu into JSON for a group pre-order website.

Rules:
- Copy, don't invent. Use the dish names, descriptions and prices exactly as printed. Never guess a price, a dish or a dietary symbol.
- Output one JSON object in a single code block, in exactly this format:

{
  "kind": "a-la-carte",
  "title": "<menu name, for example Main menu>",
  "sections": [
    { "title": "<section heading>", "note": "<optional line printed under the heading>", "items": [
      { "name": "<dish>", "price": 7.70, "desc": "<description, if printed>", "diet": ["v"] },
      { "name": "<dish with sizes or versions>", "desc": "<description>", "options": [
        { "label": "<version>", "price": 16.50 }, { "label": "<version>", "price": 15.50 } ] },
      { "name": "<paid extra, such as Swap to gluten-free base>", "price": 1.70, "swap": true }
    ] }
  ]
}

- price: a number in pounds, no £ sign (7.70, not "£7.70").
- diet: only these codes, and only where the menu marks the dish: "v" vegetarian, "vg" vegan, "gf" gluten-free, "df" dairy-free. Leave diet out when the menu shows nothing. Don't add a code because a dish sounds suitable.
- options: use when one dish has several prices (sizes, fillings, meat or veg versions). Each option then has its own price and the dish has no price of its own. If the prices have no printed labels (for example "4.20 | 5.90"), label them "Regular" and "Large" in price order and list that under the things you were unsure about.
- If two dishes in different sections share a name, keep both names exactly as printed; the section tells them apart.
- swap: true for paid add-ons and swaps that change another dish, such as a gluten-free base or extra toppings.
- Leave out drinks, set menus and anything without a price, unless I ask for them.
- Keep the sections and dishes in the order they appear on the menu.
- Leave out "id" fields; the website creates them.

After the JSON, list anything you were unsure about: prices you couldn't read clearly, symbols you couldn't identify, dishes that might be a set menu, and anything you left out. If there's nothing, say "Nothing uncertain".
```

## Tips

- Dietary symbols are small, and some look alike (Margherita's gluten-free and dairy-free symbols are both dark circles, marked G and D). If Claude lists a symbol as uncertain, zoom into that part of the menu, take a screenshot and ask it again with the screenshot.
- Claude copies spelling as printed (for example "Sicillia"). Correct it on the admin page if the restaurant is happy for you to.

- A clear PDF reads best. For a photo, shoot it straight on in good light, one page per photo.
- Long menus: ask Claude to do one page or a few sections at a time, then ask it to join them into one JSON.
- If **Check menu** reports an error, paste the error back into the same chat and ask Claude to fix it.
