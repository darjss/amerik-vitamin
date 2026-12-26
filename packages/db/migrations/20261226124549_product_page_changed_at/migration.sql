ALTER TABLE "shop"."products" ADD COLUMN "page_changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "shop"."products" SET "page_changed_at" = "created_at";--> statement-breakpoint
CREATE FUNCTION "shop"."set_product_page_changed_at"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."page_changed_at" := now();
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "products_set_page_changed_at" BEFORE UPDATE ON "shop"."products"
FOR EACH ROW WHEN (
  OLD."brand_id" IS DISTINCT FROM NEW."brand_id" OR
  OLD."category_id" IS DISTINCT FROM NEW."category_id" OR
  OLD."line" IS DISTINCT FROM NEW."line" OR
  OLD."potency" IS DISTINCT FROM NEW."potency" OR
  OLD."count" IS DISTINCT FROM NEW."count" OR
  OLD."form" IS DISTINCT FROM NEW."form" OR
  OLD."flavor" IS DISTINCT FROM NEW."flavor" OR
  OLD."base" IS DISTINCT FROM NEW."base" OR
  OLD."name" IS DISTINCT FROM NEW."name" OR
  OLD."name_mn" IS DISTINCT FROM NEW."name_mn" OR
  OLD."slug" IS DISTINCT FROM NEW."slug" OR
  OLD."price" IS DISTINCT FROM NEW."price" OR
  OLD."images" IS DISTINCT FROM NEW."images" OR
  OLD."description" IS DISTINCT FROM NEW."description" OR
  OLD."label" IS DISTINCT FROM NEW."label" OR
  OLD."gtin" IS DISTINCT FROM NEW."gtin" OR
  OLD."serving_size" IS DISTINCT FROM NEW."serving_size" OR
  OLD."servings" IS DISTINCT FROM NEW."servings" OR
  OLD."daily_units" IS DISTINCT FROM NEW."daily_units" OR
  OLD."active" IS DISTINCT FROM NEW."active" OR
  (coalesce(OLD."stock", 1) > 0) IS DISTINCT FROM (coalesce(NEW."stock", 1) > 0)
) EXECUTE FUNCTION "shop"."set_product_page_changed_at"();
