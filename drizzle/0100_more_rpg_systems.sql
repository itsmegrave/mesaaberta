-- 27 more RPG systems, listed after the seeded ones (position 1000, then A to Z).
INSERT INTO "systems" ("name", "slug", "position") VALUES
	('2d6World 2ª Edição', '2d6world-2-edicao', 1000),
	('Atomic Highway', 'atomic-highway', 1000),
	('Bestiário do Folclore Brasileiro', 'bestiario-do-folclore-brasileiro', 1000),
	('Black Powder and Brimstone', 'black-powder-and-brimstone', 1000),
	('Colostle', 'colostle', 1000),
	('Dungeon Crawler Carl RPG', 'dungeon-crawler-carl-rpg', 1000),
	('Grizzled Adventurers', 'grizzled-adventurers', 1000),
	('Guaxinins e Gambiarras', 'guaxinins-e-gambiarras', 1000),
	('Ker Nethalas', 'ker-nethalas', 1000),
	('Koboa', 'koboa', 1000),
	('Legacy of Dragons', 'legacy-of-dragons', 1000),
	('Mazes', 'mazes', 1000),
	('Nero Industries', 'nero-industries', 1000),
	('Odisseia do Gigante', 'odisseia-do-gigante', 1000),
	('Omios Ures', 'omios-ures', 1000),
	('Raptor Ruckus', 'raptor-ruckus', 1000),
	('REGEN', 'regen', 1000),
	('Roubatumbas', 'roubatumbas', 1000),
	('Shadows Over Sol', 'shadows-over-sol', 1000),
	('Sickest Witch', 'sickest-witch', 1000),
	('Stonetop', 'stonetop', 1000),
	('Sussurros da Floresta', 'sussurros-da-floresta', 1000),
	('Through Sunken Lands', 'through-sunken-lands', 1000),
	('Torque Borg', 'torque-borg', 1000),
	('UED - Você é a Resistência', 'ued-voce-e-a-resistencia', 1000),
	('Vampiro de Mil Anos', 'vampiro-de-mil-anos', 1000),
	('Zombicide: Chronicles', 'zombicide-chronicles', 1000)
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- The Cosmere RPG has one core book per world. The entry we had is the Stormlight one; its slug stays,
-- so links and filters keep working. Mistborn sits right after it.
UPDATE "systems" SET "name" = 'Cosmere RPG: Guerra das Tempestades', "updated_at" = now() WHERE "slug" = 'cosmere-roleplaying-game';--> statement-breakpoint
INSERT INTO "systems" ("name", "slug", "position") VALUES
	('Cosmere RPG: Mistborn', 'cosmere-rpg-mistborn', 145)
ON CONFLICT DO NOTHING;
