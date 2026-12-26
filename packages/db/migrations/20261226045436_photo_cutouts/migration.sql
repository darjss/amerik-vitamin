CREATE TYPE "shop"."cutout_charm" AS ENUM('fish', 'sun', 'orange', 'crystal', 'bolt', 'moon');--> statement-breakpoint
CREATE TYPE "shop"."cutout_side" AS ENUM('left', 'right');--> statement-breakpoint
CREATE TABLE "shop"."photo_cutouts" (
	"photo" text PRIMARY KEY,
	"image" text NOT NULL,
	"charm" "shop"."cutout_charm",
	"side" "shop"."cutout_side" NOT NULL
);
