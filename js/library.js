// The Library: reference recipes that breweries and brewing bodies gave to homebrewers.
// The app shows them read-only. To brew one, a person copies it into their own recipes
// (copyFromLibrary() in app.js), and the copy is theirs to change. Nothing here is ever saved
// or changed: libraryRecipe() and libraryList() hand out copies.
//
// Each recipe is in the app's own model, all metric, plus a `lib` block:
//   src      a key of LIBRARY_SOURCES
//   url      the page of this recipe, when the source has one page per recipe
//   brewery, place, about (one line), first (when the beer was first brewed, DIY Dog only)
//   stated   the numbers that the source gives for the beer: og, fg, abv, ibu, ebc (any can be missing)
//   twist    extra ingredients and instructions that the source gives in words
//   filled   what the source did not say and Gyle filled in, for this recipe only
//
// What was done to every recipe of a source is in LIBRARY_SOURCES[src].filled. The rules:
// - Amounts and times are the source's. Ounces, pounds and °F were converted to grams, kg and °C.
// - The efficiency and the yeast attenuation are set so that Gyle's OG and FG come out at the
//   source's numbers, unless the source states an efficiency (then that one is used).
// - Potential and colour of the malts are typical values, from memory. So is the alpha acid of a
//   hop when the source gives none. Check them against the sack and the packet.
// - The style is Gyle's reading of the beer, as a BJCP 2021 name where one fits.
//
// This file holds the first, hand-made set. The much larger second set is in library-more.js, which
// loadLibrary() reads only when a person opens the Library, so that the app starts fast. That set
// was converted by a script. Its extra rules are at the top of that file.
//
// The Malt Miller's pages give no weight for each malt. Its recipes have a malt split that is Gyle's
// guess, and the first line of that source's `filled` list says so. Keep that line.
//
// A source with `plain: true` is not a brewery: its recipes keep their own name in a copy.
//
// DIY Dog data: the `punkapi-db` package 2.6.0 (MIT licence, Sam Mason), which holds BrewDog's
// DIY Dog recipes. BrewDog's terms for DIY Dog: free to use and share, not for commercial use.

const ferm = (name, amount, potential, color, type = 'grain') => ({ name, type, amount, potential, color });
const hop = (name, alpha, amount, use, time, form = 'pellet') => ({ name, form, alpha, amount, use, time });
const yeast = (name, lab, attenuation, form) => ({ name, lab, form, attenuation, amount: 1 });

export const LIBRARY_SOURCES = {
  diydog: {
    name: 'DIY Dog', by: 'BrewDog', url: 'https://brewdogmedia.s3.eu-west-2.amazonaws.com/docs/2019+DIY+DOG+-+V8.pdf',
    about: 'BrewDog gave away the recipe of every beer it made, each one scaled to 20 litres. DIY Dog is free to use and share, but not for commercial use.',
    filled: [
      'DIY Dog gives no alpha acid for the hops. Gyle uses typical values.',
      'DIY Dog adds most hops at the "start", "middle" or "end" of the boil. Gyle puts them at 60, 30 and 0 minutes.',
      'Gyle counts no bitterness for hops at 0 minutes, so its IBU can be lower than the IBU that BrewDog states.',
      'DIY Dog gives no time for the fermentation and for the dry hops. Gyle uses 14 days and 4 days.',
      'The efficiency and the yeast attenuation are set so that Gyle\'s OG and FG match BrewDog\'s.',
    ],
  },
  avery: {
    name: 'averybrewing.com', by: 'Avery Brewing',
    about: 'Avery puts a homebrew recipe on the page of each of its main beers, for a batch of 5 US gallons (19 litres).',
    filled: ['Avery gives the hops in ounces. Gyle converted them to grams.', 'The yeast attenuation is set so that Gyle\'s FG matches Avery\'s.'],
  },
  aha: {
    name: 'American Homebrewers Association', by: 'American Homebrewers Association',
    about: 'Free recipe pages of the American Homebrewers Association. Each page says where its recipe comes from.',
    filled: ['Gyle uses the metric amounts that the page gives.', 'The yeast attenuation is set so that Gyle\'s FG matches the page. Where the page states no efficiency, the efficiency is set to match its OG.'],
  },
  sierra: {
    name: 'sierranevada.com', by: 'Sierra Nevada Brewing',
    about: 'Sierra Nevada published the homebrew recipe for its Pale Ale on its own website.',
    filled: ['The recipe is in ounces and °F. Gyle converted it to grams and °C.', 'The yeast attenuation is set so that Gyle\'s FG matches the recipe (2.8 °Plato, 1.011).'],
  },
  crisp: {
    name: 'crispmalt.com', by: 'Crisp Malt', url: 'https://crispmalt.com/recipes/',
    about: 'Crisp Malt, a maltster in Norfolk, publishes recipes for brewers who use its malts. Each one is for a brewery batch of 1,630 litres (10 UK barrels).',
    filled: [
      'Gyle scaled the recipe from 1,630 litres to 20 litres. It kept the proportions of the malts and set their weight for 72 % efficiency, so that the OG matches Crisp\'s.',
      'Crisp adds hops at the "start" or "middle" of the boil, or at "flame out". Gyle puts them at the full boil time, at half of it and at 0 minutes.',
      'The hop weights are for a brewery, which gets more bitterness from its hops. Gyle\'s IBU is lower than the IBU that Crisp states.',
      'Crisp names most malts and yeasts without a maker\'s numbers. Gyle uses typical colours and potentials for the malts.',
      'Crisp gives no fermentation time. Gyle uses 14 days.',
      'The yeast attenuation is set so that Gyle\'s FG matches Crisp\'s.',
    ],
  },
  castle: {
    name: 'castlemalting.com', by: 'Castle Malting', url: 'https://www.castlemalting.com/CastleMaltingBeerRecipes.asp?Language=English',
    about: 'Castle Malting, a maltster in Belgium, publishes recipes for brewers who use its malts. Each one is for 100 litres.',
    filled: [
      'Gyle scaled the recipe from 100 litres to 20 litres. It kept the proportions of the malts and set their weight for 72 % efficiency, so that the OG matches the page.',
      'The page says when to add each hop as minutes after the start of the boil. Gyle shows minutes before the end.',
      'The page gives OG and FG in °Plato. Gyle converted them.',
      'Gyle uses typical colours and potentials for the malts.',
      'The primary fermentation takes the "about" number of days that the page gives. Gyle left out the short rest at 8 °C.',
      'The yeast attenuation is set so that Gyle\'s FG matches the page.',
    ],
  },
  ahafree: {
    name: 'American Homebrewers Association', by: 'American Homebrewers Association', url: 'https://homebrewersassociation.org/homebrew-recipes/', plain: true,
    about: 'Recipes from the free pages of the American Homebrewers Association: recipes by homebrewers, competition winners and clone recipes. Pages for members only are not in Gyle.',
    filled: [
      'A script read the ingredient list of the page. Read the page before you brew: its directions can hold steps that Gyle does not show.',
      'Where the page gives US and metric amounts, Gyle uses the metric ones. It converted the others.',
      'The efficiency is set so that Gyle\'s OG matches the page, with typical colours and potentials for the malts. It can differ from the efficiency that the page states.',
      'The yeast attenuation is set so that Gyle\'s FG matches the page.',
      'Gyle shows one mash step and one fermentation step. Where the page gives no fermentation time, Gyle uses 14 days.',
      'The style is Gyle\'s reading of the name and of the category on the page.',
    ],
  },
  maltmiller: {
    name: 'themaltmiller.co.uk', by: 'The Malt Miller', url: 'https://www.themaltmiller.co.uk/product-category/ingredients/recipes/all-grain-recipes/',
    about: 'The Malt Miller, a homebrew shop in Swindon, sells these recipes as kits. Some came from the brewery for the book The Modern Homebrewer (CAMRA). Others are the shop\'s own work, most of them made with the brewery.',
    filled: [
      'The page names the malts of a recipe but gives no weight for each one. The split between the malts is Gyle\'s guess, with typical shares for the style. It is not the malt bill of the brewery. The true weights are on the bags of the kit and, for the book recipes, in the book.',
      'Where the page gives the total weight of the grain, Gyle uses it and sets the efficiency so that the OG matches. Where the page gives none, Gyle works out the weight from the OG and from the efficiency on the page (75 % when the page gives none).',
      'Hop weights and times are from the page. The alpha acids are typical values, and so are the colours and potentials of the malts.',
      'Gyle counts the bitterness of a hop stand in its own way, so its IBU can be far from the IBU on the page.',
      'Where the page gives no fermentation time, Gyle uses 14 days in all.',
      'The yeast attenuation is set so that Gyle\'s FG matches the page.',
      'Read the page before you brew: its directions on water, dry hops and the cold crash are longer than the notes here.',
    ],
  },
};

const RECIPES = {
  'brewdog-punk-ipa': {
    name: 'Punk IPA', style: 'American IPA', batchSize: 20, boilTime: 60, efficiency: 77, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 4.38, 1.037, 3.5), ferm('Caramalt', 0.25, 1.034, 30)],
    hops: [hop('Chinook', 13, 20, 'boil', 60), hop('Ahtanum', 6, 12.5, 'boil', 60), hop('Chinook', 13, 20, 'boil', 30), hop('Ahtanum', 6, 12.5, 'boil', 30), hop('Chinook', 13, 27.5, 'boil', 0), hop('Ahtanum', 6, 12.5, 'boil', 0), hop('Simcoe', 13, 12.5, 'boil', 0), hop('Nelson Sauvin', 12, 12.5, 'boil', 0), hop('Chinook', 13, 47.5, 'dry hop', 4), hop('Ahtanum', 6, 37.5, 'dry hop', 4), hop('Simcoe', 13, 37.5, 'dry hop', 4), hop('Nelson Sauvin', 12, 20, 'dry hop', 4), hop('Cascade', 6.5, 37.5, 'dry hop', 4), hop('Amarillo', 9, 10, 'dry hop', 4)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 80, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 75 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '10/2010', about: 'Post Modern Classic. Spiky. Tropical. Hoppy.', stated: { og: 1.055, fg: 1.011, abv: 5.6, ibu: 40, ebc: 15 } },
  },
  'brewdog-punk-ipa-2007': {
    name: 'Punk IPA (2007 to 2010)', style: 'American IPA', batchSize: 20, boilTime: 60, efficiency: 68, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 5.3, 1.037, 3.5)],
    hops: [hop('Ahtanum', 6, 17.5, 'boil', 60), hop('Chinook', 13, 15, 'boil', 60), hop('Crystal', 4, 17.5, 'boil', 30), hop('Chinook', 13, 17.5, 'boil', 30), hop('Ahtanum', 6, 17.5, 'boil', 0), hop('Chinook', 13, 27.5, 'boil', 0), hop('Crystal', 4, 17.5, 'boil', 0), hop('Motueka', 7, 17.5, 'boil', 0)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 82, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '04/2007', about: 'Post Modern Classic. Spiky. Tropical. Hoppy.', stated: { og: 1.056, fg: 1.01, abv: 6, ibu: 60, ebc: 17 } },
  },
  'brewdog-dead-pony-club': {
    name: 'Dead Pony Club', style: 'American Pale Ale', batchSize: 20, boilTime: 60, efficiency: 73, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 2.79, 1.037, 3.5), ferm('Caramalt', 0.63, 1.034, 30), ferm('Crystal 150', 0.19, 1.034, 150)],
    hops: [hop('Simcoe', 13, 5, 'boil', 60), hop('Citra', 12.5, 5, 'boil', 60), hop('Simcoe', 13, 5, 'boil', 30), hop('Citra', 12.5, 5, 'boil', 30), hop('Simcoe', 13, 50, 'dry hop', 4), hop('Citra', 12.5, 75, 'dry hop', 4), hop('Mosaic', 12, 62.5, 'dry hop', 4)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 70, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 62, time: 75 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '03/2012', about: 'West Coast Kicks. Citrusy. Zesty. Bright.', stated: { og: 1.04, fg: 1.012, abv: 3.8, ibu: 35, ebc: 25 } },
  },
  'brewdog-5am-saint': {
    name: '5am Saint', style: 'American Amber Ale', batchSize: 20, boilTime: 60, efficiency: 73, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 2.56, 1.037, 3.5), ferm('Caramalt', 0.88, 1.034, 30), ferm('Munich Malt', 0.63, 1.037, 15), ferm('Crystal 150', 0.38, 1.034, 150), ferm('Dark Crystal', 0.13, 1.033, 240)],
    hops: [hop('Cascade', 6.5, 2.5, 'boil', 60), hop('Amarillo', 9, 2.5, 'boil', 60), hop('Nelson Sauvin', 12, 2.5, 'boil', 30), hop('Amarillo', 9, 12.5, 'boil', 0), hop('Nelson Sauvin', 12, 12.5, 'boil', 0), hop('Simcoe', 13, 25, 'dry hop', 4), hop('Cascade', 6.5, 50, 'dry hop', 4), hop('Ahtanum', 6, 25, 'dry hop', 4), hop('Nelson Sauvin', 12, 12.5, 'dry hop', 4), hop('Centennial', 10, 50, 'dry hop', 4), hop('Amarillo', 9, 25, 'dry hop', 4)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 76, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 62, time: 75 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '06/2009', about: 'Bittersweet Chaos. Malty. Fruity. Bite.', stated: { og: 1.05, fg: 1.012, abv: 5, ibu: 30, ebc: 60 } },
  },
  'brewdog-elvis-juice': {
    name: 'Elvis Juice V2.0', style: 'American IPA', batchSize: 20, boilTime: 60, efficiency: 73, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 4.5, 1.037, 3.5), ferm('Caramalt', 0.88, 1.034, 30)],
    hops: [hop('Magnum', 13, 2.5, 'boil', 60), hop('Simcoe', 13, 12.5, 'boil', 30), hop('Amarillo', 9, 12.5, 'boil', 30), hop('Mosaic', 12, 25, 'boil', 0), hop('Citra', 12.5, 25, 'boil', 0), hop('Amarillo', 9, 12.5, 'boil', 0), hop('Simcoe', 13, 12.5, 'boil', 0), hop('Citra', 12.5, 50, 'dry hop', 4), hop('Amarillo', 9, 50, 'dry hop', 4), hop('Simcoe', 13, 50, 'dry hop', 4)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 83, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '12/2015', about: 'Citrus Infused IPA.', twist: 'Add grapefruit and orange peel into the boil and FV for extra citrus twist', stated: { og: 1.06, fg: 1.01, abv: 6.5, ibu: 60, ebc: 25 } },
  },
  'brewdog-hazy-jane': {
    name: 'Hazy Jane', style: 'Hazy IPA', batchSize: 20, boilTime: 60, efficiency: 73, carbonation: 2.4,
    fermentables: [ferm('Pale Ale Malt', 3.96, 1.037, 6), ferm('Maris Otter', 0.96, 1.038, 6), ferm('Wheat Malt', 0.6, 1.038, 4), ferm('Flaked Oats', 0.24, 1.033, 2)],
    hops: [hop('Chinook', 13, 1, 'boil', 10), hop('Chinook', 13, 20, 'boil', 0), hop('Amarillo', 9, 20, 'boil', 0), hop('Simcoe', 13, 20, 'boil', 0), hop('Citra', 12.5, 50, 'dry hop', 4), hop('Simcoe', 13, 50, 'dry hop', 4), hop('Amarillo', 9, 50, 'dry hop', 4), hop('Mosaic', 12, 50, 'dry hop', 4)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 86, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 25 }], fermentation: [{ name: 'Primary', temp: 21, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '2017', about: 'New England IPA.', stated: { og: 1.065, fg: 1.009, abv: 7.2, ibu: 30, ebc: 15 } },
  },
  'brewdog-indie-pale-ale': {
    name: 'Indie Pale Ale', style: 'American Pale Ale', batchSize: 20, boilTime: 65, efficiency: 71, carbonation: 2.4,
    fermentables: [ferm('Pale Ale Malt', 3.12, 1.037, 6), ferm('Wheat Malt', 0.3, 1.038, 4), ferm('Caramalt', 0.3, 1.034, 30), ferm('Munich Malt', 0.3, 1.037, 15)],
    hops: [hop('Simcoe', 13, 11, 'boil', 65), hop('Cascade', 6.5, 3, 'boil', 10), hop('Simcoe', 13, 5, 'boil', 0), hop('Mosaic', 12, 28, 'boil', 0)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 82, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 64, time: 75 }], fermentation: [{ name: 'Primary', temp: 21, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '2018', about: 'True Independent Craft.', stated: { og: 1.044, fg: 1.008, abv: 4.2, ibu: 30, ebc: 16.6 } },
  },
  'brewdog-trashy-blonde': {
    name: 'Trashy Blonde', style: 'Blonde Ale', batchSize: 20, boilTime: 60, efficiency: 69, carbonation: 2.4,
    fermentables: [ferm('Maris Otter Extra Pale', 3.25, 1.038, 3.5), ferm('Caramalt', 0.2, 1.034, 30), ferm('Munich Malt', 0.4, 1.037, 15)],
    hops: [hop('Amarillo', 9, 13.8, 'boil', 60), hop('Simcoe', 13, 13.8, 'boil', 60), hop('Amarillo', 9, 26.3, 'boil', 0), hop('Motueka', 7, 18.8, 'boil', 0)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 76, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 69, time: 60 }], fermentation: [{ name: 'Primary', temp: 18, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '04/2008', about: 'You Know You Shouldn\'t', stated: { og: 1.0417, fg: 1.01, abv: 4.1, ibu: 41.5, ebc: 15 }, filled: ['The source gives no mash time. Gyle uses 60 minutes.'] },
  },
  'brewdog-old-world-ipa': {
    name: 'Old World India Pale Ale', style: 'English IPA', batchSize: 20, boilTime: 60, efficiency: 65, carbonation: 2.4,
    fermentables: [ferm('Maris Otter Extra Pale', 6.25, 1.038, 3.5), ferm('Amber Malt', 0.25, 1.034, 60), ferm('Crystal 150', 0.25, 1.034, 150)],
    hops: [hop('Bramling Cross', 6, 62.5, 'boil', 60), hop('First Gold', 7.5, 50, 'boil', 0), hop('Bramling Cross', 6, 50, 'boil', 0)],
    yeasts: [yeast('1272 American Ale II', 'Wyeast', 83, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 60 }], fermentation: [{ name: 'Primary', temp: 22, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '10/2011', about: 'English India Pale Ale.', stated: { og: 1.069, fg: 1.012, abv: 7.5, ibu: 80, ebc: 50 }, filled: ['The source gives no mash time. Gyle uses 60 minutes.'] },
  },
  'brewdog-libertine-black-ale': {
    name: 'Libertine Black Ale', style: 'Black IPA', batchSize: 20, boilTime: 60, efficiency: 74, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 5.3, 1.037, 3.5), ferm('Caramalt', 0.25, 1.034, 30), ferm('Crystal 150', 0.19, 1.034, 150), ferm('Carafa Special I', 0.13, 1.032, 900), ferm('Carafa Special III', 0.19, 1.032, 1400)],
    hops: [hop('Simcoe', 13, 18.75, 'boil', 60), hop('Simcoe', 13, 18.75, 'boil', 30), hop('Simcoe', 13, 37.5, 'boil', 0), hop('Simcoe', 13, 175, 'dry hop', 4), hop('Cascade', 6.5, 37.5, 'dry hop', 4), hop('Mosaic', 12, 37.5, 'dry hop', 4)],
    yeasts: [yeast('1272 American Ale II', 'Wyeast', 81, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '03/2012', about: 'The New Black. Roasty. Hoppy. Fruity.', stated: { og: 1.068, fg: 1.013, abv: 7.2, ibu: 50, ebc: 150 } },
  },
  'brewdog-electric-india': {
    name: 'Electric India', style: 'Saison', batchSize: 20, boilTime: 60, efficiency: 73, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 3.63, 1.037, 3.5), ferm('Munich Malt', 0.13, 1.037, 15), ferm('Wheat Malt', 0.25, 1.038, 4)],
    hops: [hop('Amarillo', 9, 2.5, 'boil', 60), hop('Nelson Sauvin', 12, 5, 'boil', 30), hop('Amarillo', 9, 5, 'boil', 30), hop('Nelson Sauvin', 12, 20, 'boil', 0), hop('Amarillo', 9, 12.5, 'boil', 0)],
    yeasts: [yeast('3711 French Saison', 'Wyeast', 89, 'liquid')],
    miscs: [{ name: 'Peppercorns', type: 'spice', amount: 2.5, unit: 'g', use: 'boil', time: 30 }],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 22, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '05/2013', about: 'Vibrant Hoppy Saison.', twist: 'Honey: 62.5g at End (WP), Coriander Seeds: 8.5g at 45mins', stated: { og: 1.045, fg: 1.005, abv: 5.2, ibu: 38, ebc: 15 } },
  },
  'brewdog-77-lager': {
    name: '77 Lager', style: 'German Pils', batchSize: 20, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 3.63, 1.037, 3.5), ferm('Caramalt', 0.31, 1.034, 30), ferm('Munich Malt', 0.31, 1.037, 15)],
    hops: [hop('Hallertau Mittelfrüh', 4, 37.5, 'boil', 60), hop('Hallertau Mittelfrüh', 4, 25, 'boil', 30), hop('Tettnang', 4.5, 37.5, 'boil', 30), hop('Saaz', 3.5, 25, 'boil', 0)],
    yeasts: [yeast('2007 Pilsen Lager', 'Wyeast', 81, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 10, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '12/2008', about: 'Artisan Rebel Pilsner.', stated: { og: 1.047, fg: 1.009, abv: 4.9, ibu: 30, ebc: 12 } },
  },
  'brewdog-zeitgeist': {
    name: 'Zeitgeist', style: 'Schwarzbier', batchSize: 20, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('Lager Malt', 1.13, 1.037, 3.5), ferm('Caramalt', 0.28, 1.034, 30), ferm('Munich Malt', 2.7, 1.037, 15), ferm('Chocolate Malt', 0.23, 1.03, 900)],
    hops: [hop('Cascade', 6.5, 27.2, 'boil', 60), hop('Cascade', 6.5, 27.2, 'boil', 0)],
    yeasts: [yeast('SafLager S-189', 'Fermentis', 79, 'dry')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 60 }], fermentation: [{ name: 'Primary', temp: 15, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '12/2008', about: 'Organic Black Lager.', stated: { og: 1.0475, fg: 1.01, abv: 4.9, ibu: 32, ebc: 120 }, filled: ['The source gives no mash time. Gyle uses 60 minutes.'] },
  },
  'brewdog-alice-porter': {
    name: 'Alice Porter', style: 'American Porter', batchSize: 20, boilTime: 60, efficiency: 67, carbonation: 2.4,
    fermentables: [ferm('Extra Pale Malt', 2.63, 1.037, 3.5), ferm('Munich Malt', 0.88, 1.037, 15), ferm('Crystal 150', 0.38, 1.034, 150), ferm('Special W', 0.31, 1.03, 300), ferm('Carafa Special I', 0.44, 1.032, 900), ferm('Flaked Oats', 0.38, 1.033, 2), ferm('Torrified Wheat', 0.31, 1.035, 4)],
    hops: [hop('Magnum', 13, 5, 'boil', 60), hop('First Gold', 7.5, 25, 'boil', 30), hop('First Gold', 7.5, 25, 'boil', 0), hop('Sorachi Ace', 12, 25, 'boil', 0)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 75, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 60 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '09/2010', about: 'Enigmatic Dark Alchemy.', stated: { og: 1.053, fg: 1.013, abv: 5.2, ibu: 55, ebc: 165 }, filled: ['The source gives no mash time. Gyle uses 60 minutes.'] },
  },
  'brewdog-jet-black-heart': {
    name: 'Jet Black Heart', style: 'Sweet Stout', batchSize: 20, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('Pale Ale Malt', 2.75, 1.037, 6), ferm('Wheat Malt', 0.25, 1.038, 4), ferm('Dark Crystal', 0.19, 1.033, 240), ferm('Brown Malt', 0.38, 1.032, 150), ferm('Black Malt', 0.19, 1.025, 1300), ferm('Carafa Special I', 0.19, 1.032, 900), ferm('Flaked Oats', 0.38, 1.033, 2), ferm('Crystal 150', 0.25, 1.034, 150), ferm('Lactose', 0.38, 1.041, 0, 'sugar')],
    hops: [hop('Magnum', 13, 12.5, 'boil', 60), hop('Sorachi Ace', 12, 6.3, 'boil', 30)],
    yeasts: [yeast('1056 American Ale', 'Wyeast', 65, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 19, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '01/2016', about: 'Oatmeal Milk Stout. Dark. Roasty. Velvety.', stated: { og: 1.055, fg: 1.019, abv: 4.7, ibu: 45, ebc: 200 } },
  },
  'brewdog-riptide': {
    name: 'Riptide', style: 'Imperial Stout', batchSize: 20, boilTime: 60, efficiency: 62, carbonation: 2.4,
    fermentables: [ferm('Maris Otter Extra Pale', 5.36, 1.038, 3.5), ferm('Dark Crystal 350-400', 0.71, 1.033, 375), ferm('Carafa Special III', 0.18, 1.032, 1400), ferm('Caramalt', 0.54, 1.034, 30), ferm('Chocolate Malt', 0.25, 1.03, 900), ferm('Wheat Malt', 0.36, 1.038, 4), ferm('Flaked Oats', 0.54, 1.033, 2)],
    hops: [hop('Columbus', 15, 14.3, 'boil', 60), hop('Galena', 13, 14.3, 'boil', 60), hop('Galena', 13, 21.4, 'boil', 60), hop('Cascade', 6.5, 21.4, 'boil', 0), hop('Columbus', 15, 21.4, 'boil', 0)],
    yeasts: [yeast('1272 American Ale II', 'Wyeast', 81, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 20, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '04/2007', about: 'Twisted Merciless Stout.', twist: 'Dark muscavado sugar 285g 30mins pre boil end', stated: { og: 1.075, fg: 1.014, abv: 8, ibu: 45, ebc: 240 } },
  },
  'brewdog-dogma': {
    name: 'Dogma', style: 'Wee Heavy', batchSize: 20, boilTime: 60, efficiency: 64, carbonation: 2.4,
    fermentables: [ferm('Pale Ale Malt', 3.5, 1.037, 6), ferm('Munich Malt', 0.75, 1.037, 15), ferm('Caramalt', 0.5, 1.034, 30), ferm('Crystal Malt', 0.38, 1.034, 150), ferm('Dark Crystal', 0.5, 1.033, 240), ferm('Wheat Malt', 1, 1.038, 4), ferm('Flaked Oats', 1, 1.033, 2), ferm('Chocolate Malt', 0.25, 1.03, 900), ferm('Smoked Malt', 0.06, 1.037, 6), ferm('Amber Malt', 0.25, 1.034, 60), ferm('Brown Malt', 0.25, 1.032, 150)],
    hops: [hop('Saaz', 3.5, 75, 'boil', 60), hop('First Gold', 7.5, 10, 'boil', 60)],
    yeasts: [yeast('2007 Pilsen Lager', 'Wyeast', 71, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 65, time: 75 }], fermentation: [{ name: 'Primary', temp: 12, days: 14 }],
    lib: { src: 'diydog', brewery: 'BrewDog', place: 'Ellon, Scotland', first: '07/2013', about: 'Revamped Wee Heavy. Luscious. Malty. Fruity.', twist: 'Heather Honey: 125g', stated: { og: 1.08, fg: 1.023, abv: 7.5, ibu: 30, ebc: 46 } },
  },
  'avery-white-rascal': {
    name: 'White Rascal', style: 'Witbier', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('2-Row Pale Malt', 2.14, 1.036, 4), ferm('Wheat Malt', 2.14, 1.038, 4)],
    hops: [hop('Bravo', 15.6, 4.3, 'boil', 60), hop('Bravo', 15.6, 5.7, 'boil', 30), hop('Sterling', 6.8, 7.7, 'boil', 0), hop('Hersbrucker', 4.5, 5.1, 'boil', 0)],
    yeasts: [yeast('3944 Belgian Witbier', 'Wyeast', 80, 'liquid')],
    miscs: [{ name: 'Coriander', type: 'spice', amount: 8.8, unit: 'g', use: 'boil', time: 0 }, { name: 'Bitter orange peel', type: 'spice', amount: 2, unit: 'g', use: 'boil', time: 0 }, { name: 'Sweet orange peel', type: 'spice', amount: 7.9, unit: 'g', use: 'boil', time: 0 }],
    mash: [{ name: 'Saccharification', temp: 66, time: 60 }], fermentation: [{ name: 'Primary', temp: 19, days: 10 }, { name: 'Diacetyl rest', temp: 25, days: 4 }],
    lib: { src: 'avery', url: 'https://www.averybrewing.com/brews/white-rascal', brewery: 'Avery Brewing', place: 'Boulder, Colorado', about: 'Belgian-style white ale with coriander and orange peel.', stated: { og: 1.05, fg: 1.01, abv: 5.6 }, filled: ['Avery gives the grain as percentages. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach the original gravity that Avery states.', 'Avery gives no mash temperature. Gyle uses 66 °C for 60 minutes.'] },
  },
  'avery-ipa': {
    name: 'Avery IPA', style: 'American IPA', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('2-Row Pale Malt', 4.79, 1.036, 4), ferm('Munich Malt 10L', 0.2, 1.037, 25), ferm('Caramel Malt 120L', 0.1, 1.033, 319)],
    hops: [hop('Columbus', 13.9, 6.8, 'boil', 60), hop('Columbus', 13.9, 7.7, 'boil', 30), hop('Cascade', 6.9, 46, 'boil', 0), hop('Centennial', 9.5, 46, 'boil', 0), hop('Chinook', 11.4, 46, 'boil', 0)],
    yeasts: [yeast('London Ale', '', 84, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 60 }], fermentation: [{ name: 'Primary', temp: 20, days: 14 }],
    lib: { src: 'avery', url: 'https://www.averybrewing.com/brews/avery-ipa', brewery: 'Avery Brewing', place: 'Boulder, Colorado', about: 'Colorado India pale ale.', stated: { og: 1.058, fg: 1.009, abv: 6.5 }, filled: ['Avery gives the grain as percentages. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach the original gravity that Avery states.', 'Avery gives no mash temperature. Gyle uses 66 °C for 60 minutes.'] },
  },
  'avery-ellies-brown-ale': {
    name: 'Ellie\'s Brown Ale', style: 'American Brown Ale', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('2-Row Pale Malt', 4.01, 1.036, 4), ferm('Chocolate Malt', 0.33, 1.03, 900), ferm('Munich Malt', 0.32, 1.037, 15), ferm('Caramel Malt 120L', 0.21, 1.033, 319), ferm('Honey Malt', 0.11, 1.037, 50)],
    hops: [hop('Bullion', 7.6, 3.7, 'boil', 60), hop('Sterling', 5.1, 9.1, 'boil', 30), hop('Sterling', 5.1, 29, 'boil', 0)],
    yeasts: [yeast('London Ale', '', 75, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 60 }], fermentation: [{ name: 'Primary', temp: 20, days: 14 }],
    lib: { src: 'avery', url: 'https://www.averybrewing.com/brews/ellies-brown-ale', brewery: 'Avery Brewing', place: 'Boulder, Colorado', about: 'American brown ale.', stated: { og: 1.056, fg: 1.014, abv: 5.5 }, filled: ['Avery gives the grain as percentages. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach the original gravity that Avery states.', 'Avery gives no mash temperature. Gyle uses 66 °C for 60 minutes.'] },
  },
  'avery-maharaja': {
    name: 'Maharaja IPA', style: 'Double IPA', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('2-Row Pale Malt', 7.44, 1.036, 4), ferm('Victory Malt', 0.25, 1.034, 55), ferm('Caramel Malt 120L', 0.25, 1.033, 319)],
    hops: [hop('Columbus', 13.9, 31, 'boil', 60), hop('Columbus', 13.9, 31, 'boil', 30), hop('Centennial', 13.9, 62, 'boil', 0), hop('Simcoe', 11.4, 62, 'boil', 0), hop('Simcoe', 13, 124, 'dry hop', 4), hop('Centennial', 10, 62, 'dry hop', 4), hop('Chinook', 13, 62, 'dry hop', 4)],
    yeasts: [yeast('London Ale', '', 87, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 60 }], fermentation: [{ name: 'Primary', temp: 20, days: 14 }],
    lib: { src: 'avery', url: 'https://www.averybrewing.com/brews/maharaja-ipa', brewery: 'Avery Brewing', place: 'Boulder, Colorado', about: 'Imperial India pale ale.', stated: { og: 1.09, fg: 1.012, abv: 10 }, filled: ['Avery gives the grain as percentages. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach the original gravity that Avery states.', 'Avery gives no mash temperature. Gyle uses 66 °C for 60 minutes.', 'Avery gives no alpha acid and no time for the dry hops. Gyle uses its own alpha values and 4 days.'] },
  },
  'avery-old-jubilation': {
    name: 'Old Jubilation Ale', style: 'British Strong Ale', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('2-Row Pale Malt', 5.81, 1.036, 4), ferm('Special Roast', 0.31, 1.033, 100), ferm('Victory Malt', 0.31, 1.034, 55), ferm('Chocolate Malt', 0.11, 1.03, 900), ferm('Black Malt', 0.05, 1.025, 1300)],
    hops: [hop('Bullion', 7.6, 9.6, 'boil', 60), hop('Bullion', 7.6, 15, 'boil', 30), hop('Bullion', 7.6, 29, 'boil', 0)],
    yeasts: [yeast('London Ale', '', 81, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 60 }], fermentation: [{ name: 'Primary', temp: 20, days: 14 }],
    lib: { src: 'avery', url: 'https://www.averybrewing.com/brews/old-jubilation-ale', brewery: 'Avery Brewing', place: 'Boulder, Colorado', about: 'English strong ale for the winter.', stated: { og: 1.074, fg: 1.014, abv: 8.3 }, filled: ['Avery gives the grain as percentages. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach the original gravity that Avery states.', 'Avery gives no mash temperature. Gyle uses 66 °C for 60 minutes.'] },
  },
  'avery-the-kaiser': {
    name: 'The Kaiser', style: 'Imperial Oktoberfest', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('2-Row Pale Malt', 4.8, 1.036, 4), ferm('Vienna Malt', 0.88, 1.036, 8), ferm('Munich Malt', 0.88, 1.037, 15), ferm('Dark Munich Malt', 0.59, 1.037, 23), ferm('Aromatic Malt', 0.28, 1.036, 50)],
    hops: [hop('Hallertau', 2.7, 17, 'boil', 60), hop('Magnum', 13.6, 5.7, 'boil', 60), hop('Sterling', 6, 11, 'boil', 30), hop('Tettnang', 2.4, 14, 'boil', 0), hop('Hersbrucker', 2.7, 14, 'boil', 0)],
    yeasts: [yeast('Weihenstephan lager yeast', '', 82, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 60 }], fermentation: [{ name: 'Primary, start', temp: 13, days: 5 }, { name: 'Primary, from the middle', temp: 10, days: 16 }],
    lib: { src: 'avery', url: 'https://www.averybrewing.com/brews/the-kaiser', brewery: 'Avery Brewing', place: 'Boulder, Colorado', about: 'Imperial Oktoberfest lager.', stated: { og: 1.085, fg: 1.015, abv: 8 }, filled: ['Avery gives the grain as percentages. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach the original gravity that Avery states.', 'Avery gives no mash temperature. Gyle uses 66 °C for 60 minutes.'] },
  },
  'avery-the-reverend': {
    name: 'The Reverend', style: 'Belgian Dark Strong Ale', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('2-Row Pale Malt', 6.81, 1.036, 4), ferm('Aromatic Malt', 0.28, 1.036, 50), ferm('Special B', 0.14, 1.03, 300), ferm('Caramel Malt 45L', 0.14, 1.034, 119), ferm('Caramel Malt 20L', 0.14, 1.034, 52), ferm('Dark Candi Sugar', 0.5, 1.036, 180, 'sugar')],
    hops: [hop('Sterling', 6, 9.9, 'boil', 60), hop('Sterling', 6, 7.9, 'boil', 30), hop('Sterling', 6, 24, 'boil', 0)],
    yeasts: [yeast('Westmalle yeast', '', 81, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 60 }], fermentation: [{ name: 'Primary, first half', temp: 20, days: 7 }, { name: 'Primary, free rise', temp: 24, days: 7 }],
    lib: { src: 'avery', url: 'https://www.averybrewing.com/brews/the-reverend', brewery: 'Avery Brewing', place: 'Boulder, Colorado', about: 'Belgian-style quadrupel with dark candi sugar.', stated: { og: 1.093, fg: 1.018, abv: 10 }, filled: ['Avery gives the grain as percentages. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach the original gravity that Avery states.', 'Avery gives no mash temperature. Gyle uses 66 °C for 60 minutes.'] },
  },
  'bells-two-hearted': {
    name: 'Two Hearted Ale', style: 'American IPA', batchSize: 19, boilTime: 75, efficiency: 65, carbonation: 2.4,
    fermentables: [ferm('Two-row Brewers Malt', 4.5, 1.037, 3), ferm('Pale Malt', 1.3, 1.037, 8), ferm('Caramel Malt 40L', 0.227, 1.034, 105)],
    hops: [hop('Centennial', 9.1, 34, 'boil', 45), hop('Centennial', 9.1, 34, 'boil', 30), hop('Centennial', 9.1, 99, 'dry hop', 7)],
    yeasts: [yeast('WLP001 California Ale', 'White Labs', 81, 'liquid')],
    miscs: [{ name: 'Gypsum', type: 'water agent', amount: 4, unit: 'g', use: 'mash' }],
    mash: [{ name: 'Saccharification', temp: 66, time: 45 }, { name: 'Mash out', temp: 77, time: 10 }], fermentation: [{ name: 'Primary', temp: 18, days: 7 }, { name: 'Dry hop, warm', temp: 18, days: 7 }, { name: 'Cold age', temp: 2, days: 7 }],
    lib: { src: 'aha', url: 'https://homebrewersassociation.org/homebrew-recipe/bells-two-hearted-ale-clone/', brewery: 'Bell\'s Brewery', place: 'Kalamazoo, Michigan', about: 'India pale ale with only Centennial hops. The recipe is by David Curtis and Ryan Kramer of Bell\'s General Store.', stated: { og: 1.063, fg: 1.012, abv: 6.7, ibu: 55, ebc: 20 }, filled: ['The source says to ferment "warm (ale temperature)" after a pitch at 18 °C. Gyle uses 18 °C.', 'The source says to cold age for a week and gives no temperature. Gyle uses 2 °C.'] },
  },
  'left-hand-milk-stout': {
    name: 'Milk Stout', style: 'Sweet Stout', batchSize: 19, boilTime: 90, efficiency: 77, carbonation: 2.4,
    fermentables: [ferm('Pale Malt', 3.18, 1.037, 6), ferm('Roasted Barley', 0.45, 1.025, 1200), ferm('Lactose', 0.45, 1.041, 0, 'sugar'), ferm('Crystal Malt 60L', 0.34, 1.034, 159), ferm('Munich Malt', 0.34, 1.037, 15), ferm('Chocolate Malt', 0.34, 1.03, 900), ferm('Flaked Barley', 0.227, 1.032, 3), ferm('Flaked Oats', 0.227, 1.033, 2)],
    hops: [hop('Magnum', 13, 8.5, 'boil', 60), hop('East Kent Goldings', 5, 28, 'boil', 10)],
    yeasts: [yeast('California ale yeast', '', 76, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 66, time: 90 }], fermentation: [{ name: 'Primary', temp: 21, days: 10 }, { name: 'Secondary', temp: 16, days: 7 }],
    lib: { src: 'aha', url: 'https://homebrewersassociation.org/homebrew-recipe/left-hand-milk-stout-clone/', brewery: 'Left Hand Brewing', place: 'Longmont, Colorado', about: 'Sweet stout with lactose. This is a clone recipe from the association, and the page does not say that the brewery supplied it.', twist: 'Add the lactose 15 minutes before the end of the boil.', stated: { og: 1.068, fg: 1.016, abv: 7, ibu: 19, ebc: 81 }, filled: ['The source gives no time for the primary fermentation. Gyle uses 10 days.'] },
  },
  'fullers-chiswick-bitter': {
    name: 'Chiswick Bitter', style: 'Ordinary Bitter', batchSize: 19, boilTime: 60, efficiency: 75, carbonation: 1.3,
    fermentables: [ferm('Pale Malt', 3.2, 1.037, 6), ferm('Crystal Malt 120L', 0.16, 1.033, 319)],
    hops: [hop('Target', 11, 14, 'boil', 60), hop('Northdown', 8.5, 7, 'boil', 15), hop('Challenger', 7.5, 7, 'boil', 15), hop('East Kent Goldings', 4.75, 14, 'dry hop', 5), hop('East Kent Goldings', 4.75, 14, 'dry hop', 21), hop('East Kent Goldings', 4.75, 14, 'dry hop', 7)],
    yeasts: [yeast('1968 London ESB', 'Wyeast', 75, 'liquid')],
    miscs: [{ name: 'Irish moss', type: 'fining', amount: 3, unit: 'g', use: 'boil', time: 15 }],
    mash: [{ name: 'Saccharification', temp: 65, time: 60 }, { name: 'Mash out', temp: 71, time: 10 }], fermentation: [{ name: 'Primary', temp: 17, days: 10 }, { name: 'Secondary', temp: 10, days: 21 }],
    lib: { src: 'aha', url: 'https://homebrewersassociation.org/homebrew-recipe/fullers-chiswick-bitter-clone/', brewery: 'Fuller\'s', place: 'Chiswick, London', about: 'Ordinary bitter. The page says that Drew Beechum got the recipe directly from John Keeling at Fuller\'s Griffin Brewery.', twist: 'The three dry hop additions go in the primary, in the secondary, and in the keg or cask. Fuller\'s water: Ca 268, Mg 62, Na 30, SO₄ 638, Cl 36, HCO₃ 141 ppm.', stated: { og: 1.04, fg: 1.01, ibu: 33 }, filled: ['The source gives no time for the mash out and for the dry hops. Gyle uses 10 minutes, and 5, 21 and 7 days.', 'The source says 1 to 1.5 volumes of CO₂. Gyle uses 1.3.'] },
  },
  'ruddles-best-bitter': {
    name: 'Ruddles Best Bitter', style: 'Best Bitter', type: 'extract', batchSize: 19, boilTime: 60, efficiency: 72, carbonation: 2,
    fermentables: [ferm('Extra Light Dry Malt Extract', 1.8, 1.044, 6, 'dry extract'), ferm('Crystal Malt 90L', 0.227, 1.033, 239)],
    hops: [hop('Northdown', 8, 14, 'boil', 60), hop('Bramling Cross', 6, 14, 'boil', 60), hop('Fuggle', 4.5, 32, 'boil', 20), hop('East Kent Goldings', 5, 28, 'boil', 0)],
    yeasts: [yeast('1275 Thames Valley Ale', 'Wyeast', 78, 'liquid')],
    miscs: [{ name: 'Irish moss', type: 'fining', amount: 1, unit: 'g', use: 'boil', time: 10 }],
    mash: [{ name: 'Steep the crystal malt', temp: 65.5, time: 30 }], fermentation: [{ name: 'Primary', temp: 21, days: 5 }, { name: 'Secondary', temp: 15.5, days: 10 }],
    lib: { src: 'aha', url: 'https://homebrewersassociation.org/homebrew-recipe/ruddles-best-bitter-learn-to-homebrew-2025-official-recipe/', brewery: 'Ruddles Brewery', place: 'Langham, Rutland', about: 'Best bitter from malt extract and steeped crystal malt. The recipe is courtesy of Alan Dunn of Ruddles Brewery, from Charlie Papazian\'s book Homebrewer\'s Gold.', twist: 'The source offers Bramling Cross or Challenger for the second hop.', stated: { og: 1.036, fg: 1.008, abv: 3.6, ibu: 30, ebc: 24 }, filled: ['The source gives three hops in Homebrew Bittering Units (ounces × alpha acid): 4, 3 and 5. Gyle turned them into grams with 8 % alpha for Northdown, 6 % for Bramling Cross and 4.5 % for Fuggle.', 'The source gives ¼ teaspoon of Irish moss. Gyle uses 1 g.', 'The source gives no time for the secondary and no carbonation. Gyle uses 10 days and 2 volumes of CO₂.'] },
  },
  'sierra-nevada-pale-ale': {
    name: 'Pale Ale', style: 'American Pale Ale', batchSize: 19, boilTime: 90, efficiency: 72, carbonation: 2.4,
    fermentables: [ferm('Two-row Pale Malt', 4.27, 1.037, 3), ferm('Caramel Malt 60L', 0.37, 1.034, 159)],
    hops: [hop('Cascade', 6.5, 14, 'boil', 90, 'leaf'), hop('Cascade', 6.5, 21, 'boil', 60, 'leaf'), hop('Cascade', 6.5, 57, 'boil', 30, 'leaf'), hop('Cascade', 6.5, 57, 'boil', 0, 'leaf')],
    yeasts: [yeast('California ale yeast (Chico)', '', 80, 'liquid')],
    miscs: [],
    mash: [{ name: 'Saccharification', temp: 68.5, time: 60 }, { name: 'Mash out', temp: 76.5, time: 5 }], fermentation: [{ name: 'Primary', temp: 20, days: 14 }],
    lib: { src: 'sierra', url: 'https://sierranevada.com/blog/pale-ale-homebrew-recipe', brewery: 'Sierra Nevada Brewing', place: 'Chico, California', about: 'The pale ale that made Cascade hops famous. All the hops are whole cones.', stated: { og: 1.054, fg: 1.011, abv: 5.6, ibu: 38 }, filled: ['The recipe gives the grain as percentages, and it gives no batch size and no original gravity. Gyle worked out the weights for 19 litres at 72 % efficiency, to reach 13.3 °Plato (1.054). That number and the ABV and IBU are the figures that the brewery gives for the beer.', 'The recipe gives no alpha acid for the hops. Gyle uses 6.5 % for Cascade.', 'The recipe gives no fermentation time. Gyle uses 14 days at 20 °C, the pitch temperature in the recipe.'] },
  },
};

const full = r => JSON.parse(JSON.stringify({ author: r.lib.brewery, type: 'all grain', mashRatio: 3, notes: '', status: 'planning', ...r }));

// The second set, from library-more.js. loadLibrary() must finish before libraryRecipe() and
// libraryList() know those recipes. A failed load can be tried again.
let loading = null, ready = false;
export const libraryReady = () => ready;
export function loadLibrary() {
  loading ||= import('./library-more.js').then(m => { Object.assign(RECIPES, m.MORE); ready = true; }, e => { loading = null; throw e; });
  return loading;
}

// One library recipe as a full recipe in the app's model, or null. The caller gets its own copy.
export const libraryRecipe = id => (Object.hasOwn(RECIPES, id) ? full(RECIPES[id]) : null);
// Every library recipe: [{ id, data }], in the order of the files.
export const libraryList = () => Object.keys(RECIPES).map(id => ({ id, data: full(RECIPES[id]) }));
