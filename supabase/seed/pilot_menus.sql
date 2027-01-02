-- Re-runnable pilot menu import. Edit the merchant emails below before running.
-- New stores start closed and unapproved; existing approval/open state is preserved.
-- Only merchant/store/catalog rows are written; orders and order_items are untouched.

BEGIN;

DO $pilot_menu$
DECLARE
  v_bannie_email text := 'EDIT_BANNIE_MERCHANT_EMAIL';
  v_dough_house_email text := 'EDIT_DOUGH_HOUSE_MERCHANT_EMAIL';
  v_bannie_user_id uuid;
  v_dough_house_user_id uuid;
  v_bannie_merchant_id uuid;
  v_dough_house_merchant_id uuid;
  v_bannie_store_id uuid;
  v_dough_house_store_id uuid;
  v_entity_count integer;
  v_updated_rows integer;
  v_category_id uuid;
  v_merchant_id uuid;
  v_store_id uuid;
  v_item record;
BEGIN
  -- Serialize reruns so the match-before-insert item logic stays duplicate-safe.
  PERFORM pg_advisory_xact_lock(hashtext('vigilxpress-pilot-menus'));

  SELECT u.id INTO v_bannie_user_id
  FROM auth.users AS u
  WHERE lower(u.email) = lower(btrim(v_bannie_email));
  IF v_bannie_user_id IS NULL THEN
    RAISE EXCEPTION 'Pilot menu stopped: no Supabase Auth account exists for Bannie Bistro at email %. Edit v_bannie_email at the top and rerun.', v_bannie_email;
  END IF;

  SELECT u.id INTO v_dough_house_user_id
  FROM auth.users AS u
  WHERE lower(u.email) = lower(btrim(v_dough_house_email));
  IF v_dough_house_user_id IS NULL THEN
    RAISE EXCEPTION 'Pilot menu stopped: no Supabase Auth account exists for Dough House at email %. Edit v_dough_house_email at the top and rerun.', v_dough_house_email;
  END IF;

  SELECT count(*) INTO v_entity_count
  FROM public.merchants AS m
  WHERE m.owner_id = v_bannie_user_id
    AND lower(btrim(m.business_name)) = lower('Bannie Bistro');
  IF v_entity_count <> 1 THEN
    RAISE EXCEPTION 'Pilot menu stopped: expected exactly one Bannie Bistro merchant owned by the configured account; found %. Create/link the merchant record first.', v_entity_count;
  END IF;
  SELECT m.id INTO v_bannie_merchant_id
  FROM public.merchants AS m
  WHERE m.owner_id = v_bannie_user_id
    AND lower(btrim(m.business_name)) = lower('Bannie Bistro');

  SELECT count(*) INTO v_entity_count
  FROM public.merchants AS m
  WHERE m.owner_id = v_dough_house_user_id
    AND lower(btrim(m.business_name)) = lower('Dough House');
  IF v_entity_count <> 1 THEN
    RAISE EXCEPTION 'Pilot menu stopped: expected exactly one Dough House merchant owned by the configured account; found %. Create/link the merchant record first.', v_entity_count;
  END IF;
  SELECT m.id INTO v_dough_house_merchant_id
  FROM public.merchants AS m
  WHERE m.owner_id = v_dough_house_user_id
    AND lower(btrim(m.business_name)) = lower('Dough House');

  UPDATE public.merchants
  SET town = 'Sagamu', address = 'Isale Oko, Area Command Road, opposite RSS School'
  WHERE id = v_bannie_merchant_id;
  UPDATE public.merchants
  SET town = 'Sagamu', address = 'Isale Oko, beside MRS filling station, Ita Oba Road'
  WHERE id = v_dough_house_merchant_id;

  SELECT count(*) INTO v_entity_count
  FROM public.stores AS s
  WHERE s.merchant_id = v_bannie_merchant_id
    AND lower(btrim(s.name)) = lower('Bannie Bistro');
  IF v_entity_count > 1 THEN
    RAISE EXCEPTION 'Pilot menu stopped: multiple Bannie Bistro stores belong to the configured merchant; resolve duplicates before seeding.';
  ELSIF v_entity_count = 1 THEN
    SELECT s.id INTO v_bannie_store_id
    FROM public.stores AS s
    WHERE s.merchant_id = v_bannie_merchant_id
      AND lower(btrim(s.name)) = lower('Bannie Bistro');
    UPDATE public.stores
    SET name = 'Bannie Bistro', category = 'Food', description = 'Bannie Bistro pilot menu.',
        town = 'Sagamu', address = 'Isale Oko, Area Command Road, opposite RSS School'
    WHERE id = v_bannie_store_id;
  ELSE
    INSERT INTO public.stores (merchant_id, owner_id, slug, name, category, description, town, address, is_open, is_approved, is_demo)
    VALUES (v_bannie_merchant_id, v_bannie_user_id, 'bannie-bistro-sagamu', 'Bannie Bistro', 'Food', 'Bannie Bistro pilot menu.', 'Sagamu', 'Isale Oko, Area Command Road, opposite RSS School', false, false, false)
    ON CONFLICT (slug) DO NOTHING;
    SELECT s.id INTO v_bannie_store_id
    FROM public.stores AS s
    WHERE s.merchant_id = v_bannie_merchant_id AND s.slug = 'bannie-bistro-sagamu';
    IF v_bannie_store_id IS NULL THEN
      RAISE EXCEPTION 'Pilot menu stopped: store slug bannie-bistro-sagamu is already owned by another merchant.';
    END IF;
  END IF;

  SELECT count(*) INTO v_entity_count
  FROM public.stores AS s
  WHERE s.merchant_id = v_dough_house_merchant_id
    AND lower(btrim(s.name)) = lower('Dough House');
  IF v_entity_count > 1 THEN
    RAISE EXCEPTION 'Pilot menu stopped: multiple Dough House stores belong to the configured merchant; resolve duplicates before seeding.';
  ELSIF v_entity_count = 1 THEN
    SELECT s.id INTO v_dough_house_store_id
    FROM public.stores AS s
    WHERE s.merchant_id = v_dough_house_merchant_id
      AND lower(btrim(s.name)) = lower('Dough House');
    UPDATE public.stores
    SET name = 'Dough House', category = 'Food', description = 'Dough House pilot menu.',
        town = 'Sagamu', address = 'Isale Oko, beside MRS filling station, Ita Oba Road'
    WHERE id = v_dough_house_store_id;
  ELSE
    INSERT INTO public.stores (merchant_id, owner_id, slug, name, category, description, town, address, is_open, is_approved, is_demo)
    VALUES (v_dough_house_merchant_id, v_dough_house_user_id, 'dough-house-sagamu', 'Dough House', 'Food', 'Dough House pilot menu.', 'Sagamu', 'Isale Oko, beside MRS filling station, Ita Oba Road', false, false, false)
    ON CONFLICT (slug) DO NOTHING;
    SELECT s.id INTO v_dough_house_store_id
    FROM public.stores AS s
    WHERE s.merchant_id = v_dough_house_merchant_id AND s.slug = 'dough-house-sagamu';
    IF v_dough_house_store_id IS NULL THEN
      RAISE EXCEPTION 'Pilot menu stopped: store slug dough-house-sagamu is already owned by another merchant.';
    END IF;
  END IF;

  INSERT INTO public.categories (name, slug)
  VALUES
    ('Pizza 8 inch', 'pizza-8-inch'),
    ('Pizza 10 inch', 'pizza-10-inch'),
    ('Pizza 12 inch', 'pizza-12-inch'),
    ('Pizza 14 inch', 'pizza-14-inch'),
    ('Treats', 'treats'),
    ('Burgers', 'burgers'),
    ('Pastries', 'pastries'),
    ('Shawarma', 'shawarma'),
    ('Ice Cream', 'ice-cream'),
    ('Drinks', 'drinks'),
    ('Parfait', 'parfait'),
    ('Milkshake Coffee Cup', 'milkshake-coffee-cup'),
    ('Milkshake Sealed Bottle', 'milkshake-sealed-bottle'),
    ('Milkshake Teddy Bear', 'milkshake-teddy-bear'),
    ('Lunch Pack', 'lunch-pack'),
    ('Per Scoop', 'per-scoop'),
    ('Student Menu', 'student-menu'),
    ('Seafood', 'seafood'),
    ('Per Piece', 'per-piece'),
    ('Grills', 'grills'),
    ('Pepper Soup', 'pepper-soup'),
    ('Soups with Swallow', 'soups-with-swallow'),
    ('Food Tray', 'food-tray'),
    ('Wooden Food Tray', 'wooden-food-tray'),
    ('Small Chops', 'small-chops'),
    ('Platters', 'platters'),
    ('Main Dish', 'main-dish'),
    ('Sauce', 'sauce'),
    ('Breakfast', 'breakfast'),
    ('Sides', 'sides'),
    ('Finger Foods', 'finger-foods'),
    ('Donuts & Pastries', 'donuts-pastries'),
    ('Bread', 'bread'),
    ('Pizza', 'pizza'),
    ('Others', 'others'),
    ('Mocktails', 'mocktails'),
    ('Food Bowls', 'food-bowls'),
    ('Dessert', 'dessert'),
    ('Milkshake', 'milkshake'),
    ('Abula', 'abula')
  ON CONFLICT (name) DO NOTHING;

  FOR v_item IN
    SELECT menu.restaurant, menu.category, menu.item, menu.product_name, menu.price_naira, menu.unavailable
    FROM (VALUES
      ('Bannie Bistro', 'Pizza 8 inch', 'Beef', 'Pizza 8 inch - Beef', 8000::numeric, false),
      ('Bannie Bistro', 'Pizza 8 inch', 'Chicken', 'Pizza 8 inch - Chicken', 9000::numeric, false),
      ('Bannie Bistro', 'Pizza 8 inch', 'Asun', 'Pizza 8 inch - Asun', 10000::numeric, false),
      ('Bannie Bistro', 'Pizza 8 inch', 'Seafood', 'Pizza 8 inch - Seafood', 12000::numeric, false),
      ('Bannie Bistro', 'Pizza 8 inch', 'Pepperoni', 'Pizza 8 inch - Pepperoni', 10000::numeric, false),
      ('Bannie Bistro', 'Pizza 8 inch', 'Beef & Chicken', 'Pizza 8 inch - Beef & Chicken', 10000::numeric, false),
      ('Bannie Bistro', 'Pizza 8 inch', 'Extra Protein/Cheese', 'Pizza 8 inch - Extra Protein/Cheese', 2150::numeric, false),
      ('Bannie Bistro', 'Pizza 10 inch', 'Beef', 'Pizza 10 inch - Beef', 10000::numeric, false),
      ('Bannie Bistro', 'Pizza 10 inch', 'Chicken', 'Pizza 10 inch - Chicken', 11000::numeric, false),
      ('Bannie Bistro', 'Pizza 10 inch', 'Asun', 'Pizza 10 inch - Asun', 12000::numeric, false),
      ('Bannie Bistro', 'Pizza 10 inch', 'Seafood', 'Pizza 10 inch - Seafood', 15000::numeric, false),
      ('Bannie Bistro', 'Pizza 10 inch', 'Pepperoni', 'Pizza 10 inch - Pepperoni', 12000::numeric, false),
      ('Bannie Bistro', 'Pizza 10 inch', 'Beef & Chicken', 'Pizza 10 inch - Beef & Chicken', 13000::numeric, false),
      ('Bannie Bistro', 'Pizza 10 inch', 'Extra Protein/Cheese', 'Pizza 10 inch - Extra Protein/Cheese', 2150::numeric, false),
      ('Bannie Bistro', 'Pizza 12 inch', 'Beef', 'Pizza 12 inch - Beef', 13000::numeric, false),
      ('Bannie Bistro', 'Pizza 12 inch', 'Chicken', 'Pizza 12 inch - Chicken', 15000::numeric, false),
      ('Bannie Bistro', 'Pizza 12 inch', 'Asun', 'Pizza 12 inch - Asun', 16000::numeric, false),
      ('Bannie Bistro', 'Pizza 12 inch', 'Seafood', 'Pizza 12 inch - Seafood', 17000::numeric, false),
      ('Bannie Bistro', 'Pizza 12 inch', 'Pepperoni', 'Pizza 12 inch - Pepperoni', 14000::numeric, false),
      ('Bannie Bistro', 'Pizza 12 inch', 'Beef & Chicken', 'Pizza 12 inch - Beef & Chicken', 17000::numeric, false),
      ('Bannie Bistro', 'Pizza 12 inch', 'Extra Protein/Cheese', 'Pizza 12 inch - Extra Protein/Cheese', 3250::numeric, false),
      ('Bannie Bistro', 'Pizza 14 inch', 'Beef', 'Pizza 14 inch - Beef', 16200::numeric, false),
      ('Bannie Bistro', 'Pizza 14 inch', 'Chicken', 'Pizza 14 inch - Chicken', 17200::numeric, false),
      ('Bannie Bistro', 'Pizza 14 inch', 'Asun', 'Pizza 14 inch - Asun', 18200::numeric, false),
      ('Bannie Bistro', 'Pizza 14 inch', 'Seafood', 'Pizza 14 inch - Seafood', 19350::numeric, false),
      ('Bannie Bistro', 'Pizza 14 inch', 'Pepperoni', 'Pizza 14 inch - Pepperoni', 18300::numeric, false),
      ('Bannie Bistro', 'Pizza 14 inch', 'Beef & Chicken', 'Pizza 14 inch - Beef & Chicken', 20450::numeric, false),
      ('Bannie Bistro', 'Pizza 14 inch', 'Extra Protein/Cheese', 'Pizza 14 inch - Extra Protein/Cheese', 3330::numeric, false),
      ('Bannie Bistro', 'Treats', 'Phillip Cheese Steak', 'Phillip Cheese Steak', 10750::numeric, false),
      ('Bannie Bistro', 'Treats', 'Loaded Fries', 'Loaded Fries', 16150::numeric, false),
      ('Bannie Bistro', 'Treats', 'Loaded Fries II', 'Loaded Fries II', 26900::numeric, false),
      ('Bannie Bistro', 'Treats', 'Chicken Nugget', 'Chicken Nugget', 8600::numeric, false),
      ('Bannie Bistro', 'Treats', 'Crispy Chicken', 'Crispy Chicken', 8100::numeric, false),
      ('Bannie Bistro', 'Treats', 'Chips', 'Treats - Chips', 3250::numeric, false),
      ('Bannie Bistro', 'Treats', 'Chicken & Chips', 'Treats - Chicken & Chips', 8100::numeric, false),
      ('Bannie Bistro', 'Treats', 'Turkey & Chips', 'Turkey & Chips', 9200::numeric, false),
      ('Bannie Bistro', 'Treats', 'Asun & Chips', 'Asun & Chips', 9200::numeric, false),
      ('Bannie Bistro', 'Treats', 'Fried Yam', 'Fried Yam', 3250::numeric, false),
      ('Bannie Bistro', 'Treats', 'Chicken Wings/Drum', 'Chicken Wings/Drum', 2700::numeric, false),
      ('Bannie Bistro', 'Treats', 'Asun', 'Treats - Asun', 5400::numeric, true),
      ('Bannie Bistro', 'Treats', 'Sandwich', 'Treats - Sandwich', 2700::numeric, false),
      ('Bannie Bistro', 'Treats', 'Snail Snacks Small Bowl', 'Snail Snacks Small Bowl', 10750::numeric, false),
      ('Bannie Bistro', 'Treats', 'Snail Snacks Medium Bowl', 'Snail Snacks Medium Bowl', 21500::numeric, false),
      ('Bannie Bistro', 'Treats', 'Snail Snacks Big Bowl', 'Snail Snacks Big Bowl', 43000::numeric, false),
      ('Bannie Bistro', 'Treats', 'Toast Bread (1)', 'Toast Bread (1)', 2150::numeric, false),
      ('Bannie Bistro', 'Treats', 'Waffles', 'Waffles', 8600::numeric, false),
      ('Bannie Bistro', 'Treats', 'Infused Waffles', 'Infused Waffles', 8600::numeric, false),
      ('Bannie Bistro', 'Treats', 'Waffle Burger', 'Waffle Burger', 9700::numeric, false),
      ('Bannie Bistro', 'Treats', 'Hot Dog Waffles', 'Hot Dog Waffles', 6450::numeric, false),
      ('Bannie Bistro', 'Treats', 'Corn Dog', 'Treats - Corn Dog', 6450::numeric, false),
      ('Bannie Bistro', 'Treats', 'Pancake', 'Pancake', 5400::numeric, false),
      ('Bannie Bistro', 'Treats', 'Egg/Syrup/Fruit', 'Egg/Syrup/Fruit', 3250::numeric, false),
      ('Bannie Bistro', 'Treats', 'Coffee', 'Treats - Coffee', 2180::numeric, false),
      ('Bannie Bistro', 'Treats', 'Popcorn', 'Popcorn', 1100::numeric, false),
      ('Bannie Bistro', 'Treats', 'Plantain Chips Small', 'Plantain Chips Small', 1100::numeric, true),
      ('Bannie Bistro', 'Treats', 'Plantain Chips Big', 'Plantain Chips Big', 2700::numeric, true),
      ('Bannie Bistro', 'Burgers', 'Beef Burger', 'Beef Burger', 6400::numeric, false),
      ('Bannie Bistro', 'Burgers', 'Chicken Burger', 'Chicken Burger', 7000::numeric, false),
      ('Bannie Bistro', 'Burgers', 'Double Decker', 'Double Decker', 12000::numeric, false),
      ('Bannie Bistro', 'Burgers', 'Box of 6 Mini Burgers & Turkey', 'Box of 6 Mini Burgers & Turkey', 29000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Single', 'Single', 4000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Double', 'Double', 5000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Combo', 'Combo', 6000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Triple', 'Triple', 6000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Chips Shawarma', 'Chips Shawarma', 8600::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Longest', 'Longest', 12000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Asun Shawarma', 'Asun Shawarma', 7000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Extra Protein', 'Extra Protein', 1000::numeric, false),
      ('Bannie Bistro', 'Shawarma', 'Extra Cream', 'Extra Cream', 1000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Small Cup', 'Ice Cream - Small Cup', 3000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Medium Cup', 'Ice Cream - Medium Cup', 4500::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Big Cup', 'Ice Cream - Big Cup', 6000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Waffles topping Small', 'Waffles topping Small', 1000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Waffles topping Medium', 'Waffles topping Medium', 2000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Waffles topping Large', 'Waffles topping Large', 2500::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Toppings Small', 'Toppings Small', 1000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Toppings Medium', 'Toppings Medium', 1500::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Toppings Large', 'Toppings Large', 2000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Oreo topping Small', 'Oreo topping Small', 1000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Oreo topping Medium', 'Oreo topping Medium', 1500::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Oreo topping Large', 'Oreo topping Large', 2000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Coconut topping Small', 'Coconut topping Small', 1000::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Coconut topping Medium', 'Coconut topping Medium', 1500::numeric, false),
      ('Bannie Bistro', 'Ice Cream', 'Coconut topping Large', 'Coconut topping Large', 2000::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Boba Tea Taro 500ml', 'Boba Tea Taro 500ml', 8100::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Boba Tea Strawberry 500ml', 'Boba Tea Strawberry 500ml', 8100::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Boba Tea Matcha 500ml', 'Boba Tea Matcha 500ml', 8100::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Boba Tea Vanilla 500ml', 'Boba Tea Vanilla 500ml', 8500::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Fruity Zobo', 'Fruity Zobo', 1100::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Pineapple Juice', 'Pineapple Juice', 1650::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Chapman', 'Chapman', 3250::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Cocktail/Mocktail', 'Cocktail/Mocktail', 3800::numeric, false),
      ('Bannie Bistro', 'Drinks', 'Yoghurt', 'Yoghurt', 8100::numeric, false),
      ('Bannie Bistro', 'Parfait', 'Small Cup', 'Parfait - Small Cup', 4000::numeric, false),
      ('Bannie Bistro', 'Parfait', 'Medium Cup', 'Parfait - Medium Cup', 5500::numeric, false),
      ('Bannie Bistro', 'Parfait', 'Big Cup', 'Parfait - Big Cup', 6500::numeric, false),
      ('Bannie Bistro', 'Parfait', 'Bigger Cup', 'Bigger Cup', 9700::numeric, false),
      ('Bannie Bistro', 'Parfait', 'Bowl', 'Bowl', 7550::numeric, false),
      ('Bannie Bistro', 'Parfait', 'Family Bowl', 'Family Bowl', 29050::numeric, false),
      ('Bannie Bistro', 'Milkshake Coffee Cup', 'Oreo', 'Milkshake Coffee Cup - Oreo', 6500::numeric, true),
      ('Bannie Bistro', 'Milkshake Coffee Cup', 'Vanilla', 'Milkshake Coffee Cup - Vanilla', 5400::numeric, true),
      ('Bannie Bistro', 'Milkshake Coffee Cup', 'Strawberry', 'Milkshake Coffee Cup - Strawberry', 5400::numeric, true),
      ('Bannie Bistro', 'Milkshake Coffee Cup', 'Chocolate', 'Milkshake Coffee Cup - Chocolate', 6500::numeric, true),
      ('Bannie Bistro', 'Milkshake Sealed Bottle', 'Oreo', 'Milkshake Sealed Bottle - Oreo', 8600::numeric, false),
      ('Bannie Bistro', 'Milkshake Sealed Bottle', 'Vanilla', 'Milkshake Sealed Bottle - Vanilla', 7550::numeric, false),
      ('Bannie Bistro', 'Milkshake Sealed Bottle', 'Strawberry', 'Milkshake Sealed Bottle - Strawberry', 7550::numeric, false),
      ('Bannie Bistro', 'Milkshake Sealed Bottle', 'Chocolate', 'Milkshake Sealed Bottle - Chocolate', 8600::numeric, false),
      ('Bannie Bistro', 'Milkshake Teddy Bear', 'Oreo', 'Milkshake Teddy Bear - Oreo', 10750::numeric, false),
      ('Bannie Bistro', 'Milkshake Teddy Bear', 'Vanilla', 'Milkshake Teddy Bear - Vanilla', 9700::numeric, false),
      ('Bannie Bistro', 'Milkshake Teddy Bear', 'Strawberry', 'Milkshake Teddy Bear - Strawberry', 9700::numeric, false),
      ('Bannie Bistro', 'Milkshake Teddy Bear', 'Chocolate', 'Milkshake Teddy Bear - Chocolate', 10750::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Jollof/Fried Rice/Pasta & Turkey', 'Jollof/Fried Rice/Pasta & Turkey', 10750::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Jollof/Fried Rice/Pasta & Chicken', 'Jollof/Fried Rice/Pasta & Chicken', 9700::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Jollof/Fried Rice/Pasta & Beef', 'Jollof/Fried Rice/Pasta & Beef', 7550::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Porridge & Beef', 'Porridge & Beef', 8600::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Ikokore', 'Ikokore', 7550::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Native Rice, Ponmo & Fish', 'Native Rice, Ponmo & Fish', 7550::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Native Rice, Shrimps/Fish/Beef/Ponmo', 'Native Rice, Shrimps/Fish/Beef/Ponmo', 12900::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Boiled/Fried Yam & Egg', 'Boiled/Fried Yam & Egg', 8600::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Ofada Rice & Beef/Fish/Ponmo', 'Ofada Rice & Beef/Fish/Ponmo', 7550::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Portion of Plantain', 'Portion of Plantain', 1100::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'White Rice & Beef/Ponmo/Fish', 'White Rice & Beef/Ponmo/Fish', 8600::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Beans, Plantain, Fish, Ponmo, Turkey', 'Beans, Plantain, Fish, Ponmo, Turkey', 12900::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Noodles', 'Noodles', 3250::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Noodles & Egg', 'Noodles & Egg', 4300::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Noodles, Egg & Panla', 'Noodles, Egg & Panla', 6450::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Chinese Combo', 'Chinese Combo', 21500::numeric, false),
      ('Bannie Bistro', 'Lunch Pack', 'Yamarita & Extra Egg', 'Yamarita & Extra Egg', 8600::numeric, false),
      ('Bannie Bistro', 'Per Scoop', 'Fried/Jollof/White Rice', 'Fried/Jollof/White Rice', 760::numeric, false),
      ('Bannie Bistro', 'Per Scoop', 'Plantain Portion', 'Plantain Portion', 1100::numeric, false),
      ('Bannie Bistro', 'Per Scoop', 'Coleslaw', 'Coleslaw', 1110::numeric, false),
      ('Bannie Bistro', 'Per Scoop', 'Beans', 'Beans', 860::numeric, false),
      ('Bannie Bistro', 'Student Menu', 'Jollof/Fried Rice & Beef', 'Jollof/Fried Rice & Beef', 2300::numeric, true),
      ('Bannie Bistro', 'Student Menu', 'Pasta & Beef', 'Pasta & Beef', 4300::numeric, true),
      ('Bannie Bistro', 'Student Menu', 'Pasta & Turkey/Chicken', 'Pasta & Turkey/Chicken', 6000::numeric, true),
      ('Bannie Bistro', 'Seafood', 'Platter quarter', 'Platter quarter', 32300::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Platter half', 'Platter half', 48400::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Platter full', 'Platter full', 69900::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Boil half', 'Boil half', 26900::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Boil full', 'Boil full', 37650::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Okro half', 'Okro half', 26900::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Okro full', 'Okro full', 37650::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Rice half', 'Rice half', 26900::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Rice full', 'Rice full', 37650::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Pepper Soup half', 'Pepper Soup half', 26900::numeric, false),
      ('Bannie Bistro', 'Seafood', 'Pepper Soup full', 'Pepper Soup full', 37650::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Ocean Crab', 'Ocean Crab', 7550::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Local Crab', 'Local Crab', 2150::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Prawn/Shrimps (4)', 'Prawn/Shrimps (4)', 4850::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Peeled Shrimps', 'Peeled Shrimps', 10750::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Egg', 'Per Piece - Egg', 1100::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Potatoes', 'Per Piece - Potatoes', 1110::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Corn', 'Per Piece - Corn', 1110::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Sausage', 'Per Piece - Sausage', 1110::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Snail', 'Per Piece - Snail', 3250::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Fish', 'Per Piece - Fish', 3250::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Calamari', 'Per Piece - Calamari', 6450::numeric, false),
      ('Bannie Bistro', 'Per Piece', 'Box', 'Per Piece - Box', 1650::numeric, true),
      ('Bannie Bistro', 'Grills', 'Grilled Turkey', 'Grilled Turkey', 6450::numeric, false),
      ('Bannie Bistro', 'Grills', 'Grilled Fish', 'Grills - Grilled Fish', 17200::numeric, false),
      ('Bannie Bistro', 'Grills', 'Grilled Chicken', 'Grilled Chicken', 5400::numeric, false),
      ('Bannie Bistro', 'Grills', 'Bole', 'Bole', 3250::numeric, false),
      ('Bannie Bistro', 'Grills', 'Guinea Fowl', 'Guinea Fowl', 15050::numeric, false),
      ('Bannie Bistro', 'Grills', 'Full Chicken', 'Full Chicken', 17200::numeric, false),
      ('Bannie Bistro', 'Grills', 'Owere', 'Grills - Owere', 17200::numeric, false),
      ('Bannie Bistro', 'Grills', 'Tilapia (2)', 'Tilapia (2)', 17200::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Ogunfe', 'Pepper Soup - Ogunfe', 8600::numeric, true),
      ('Bannie Bistro', 'Pepper Soup', 'Catfish', 'Catfish', 17200::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Croaker', 'Croaker', 17200::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Owere', 'Pepper Soup - Owere', 17200::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Tilapia', 'Tilapia', 12900::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Turkey', 'Pepper Soup - Turkey', 10750::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Chicken', 'Pepper Soup - Chicken', 8600::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Bokoto', 'Bokoto', 16150::numeric, false),
      ('Bannie Bistro', 'Pepper Soup', 'Assorted', 'Assorted', 8600::numeric, false),
      ('Bannie Bistro', 'Soups with Swallow', 'Vegetable Soup', 'Vegetable Soup', 8100::numeric, false),
      ('Bannie Bistro', 'Soups with Swallow', 'Ogbono/Okro with Beef', 'Ogbono/Okro with Beef', 8100::numeric, false),
      ('Bannie Bistro', 'Soups with Swallow', 'Ogbono/Okro Assorted', 'Ogbono/Okro Assorted', 8600::numeric, false),
      ('Bannie Bistro', 'Soups with Swallow', 'Ogbono/Okro with Turkey', 'Ogbono/Okro with Turkey', 10750::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Jollof/Fried Rice', 'Jollof/Fried Rice', 5400::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Pasta', 'Pasta', 5400::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Penne Pasta', 'Penne Pasta', 6450::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Basmati Jollof/Fried Rice', 'Basmati Jollof/Fried Rice', 9150::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Chicken & Chips', 'Food Tray - Chicken & Chips', 9150::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Seafood', 'Food Tray - Seafood', 21500::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Small Chops', 'Food Tray - Small Chops', 6450::numeric, true),
      ('Bannie Bistro', 'Food Tray', 'Ogbono/Okro with Swallow', 'Ogbono/Okro with Swallow', 1650::numeric, true),
      ('Bannie Bistro', 'Food Tray', 'Salad', 'Salad', 4300::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Waffles/Corn Dog', 'Waffles/Corn Dog', 7550::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Seafood Rice', 'Seafood Rice', 26900::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Juice', 'Juice', 4300::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Chocolate/Biscuit', 'Chocolate/Biscuit', 5400::numeric, true),
      ('Bannie Bistro', 'Food Tray', 'Sandwich (1)', 'Sandwich (1)', 2700::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Apple', 'Apple', 2150::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Grape', 'Grape', 6450::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Tangerine', 'Tangerine', 2150::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Watermelon/Pineapple', 'Watermelon/Pineapple', 3250::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Banana', 'Banana', 2159::numeric, true),
      ('Bannie Bistro', 'Food Tray', 'Plantain', 'Food Tray - Plantain', 3250::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Wine', 'Wine', 5400::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Snail (5)', 'Snail (5)', 16150::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Turkey Small', 'Turkey Small', 3250::numeric, true),
      ('Bannie Bistro', 'Food Tray', 'Turkey Big', 'Turkey Big', 6450::numeric, true),
      ('Bannie Bistro', 'Food Tray', 'Chicken Small', 'Chicken Small', 2700::numeric, true),
      ('Bannie Bistro', 'Food Tray', 'Plantain Chips', 'Plantain Chips', 2700::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Grilled Fish', 'Food Tray - Grilled Fish', 17200::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Cake', 'Cake', 16150::numeric, false),
      ('Bannie Bistro', 'Food Tray', 'Food Box', 'Food Box', 3250::numeric, false),
      ('Bannie Bistro', 'Wooden Food Tray', 'Tray 1', 'Tray 1', 10750::numeric, false),
      ('Bannie Bistro', 'Wooden Food Tray', 'Tray 2', 'Tray 2', 16150::numeric, false),
      ('Bannie Bistro', 'Wooden Food Tray', 'Tray 3', 'Tray 3', 26900::numeric, false),
      ('Bannie Bistro', 'Wooden Food Tray', 'Tray 4', 'Tray 4', 37650::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Box', 'Small Chops - Box', 1100::numeric, true),
      ('Bannie Bistro', 'Small Chops', 'Spring Roll', 'Spring Roll', 500::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Samosa', 'Samosa', 500::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Puff-puff (15)', 'Puff-puff (15)', 3500::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Mosa (15)', 'Mosa (15)', 4000::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Prawn in Mayo', 'Prawn in Mayo', 1500::numeric, true),
      ('Bannie Bistro', 'Small Chops', 'Prawn in Batter', 'Prawn in Batter', 1500::numeric, true),
      ('Bannie Bistro', 'Small Chops', 'Grilled Prawn Big', 'Grilled Prawn Big', 2000::numeric, true),
      ('Bannie Bistro', 'Small Chops', 'Money Bag', 'Money Bag', 600::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Snail', 'Small Chops - Snail', 3000::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Turkey', 'Small Chops - Turkey', 3000::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Chicken', 'Small Chops - Chicken', 4000::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Corn Dog', 'Small Chops - Corn Dog', 6000::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Yam Fries/Chips', 'Yam Fries/Chips', 3500::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Buttered Corn', 'Buttered Corn', 1000::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Prawn/Shrimps', 'Prawn/Shrimps', 4850::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Crab Big', 'Crab Big', 7550::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Crab Small', 'Crab Small', 2150::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Plantain', 'Small Chops - Plantain', 1110::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Mini Pack', 'Mini Pack', 1100::numeric, true),
      ('Bannie Bistro', 'Small Chops', 'Medium Pack', 'Medium Pack', 1650::numeric, true),
      ('Bannie Bistro', 'Small Chops', 'Turkey Plate', 'Turkey Plate', 4300::numeric, false),
      ('Bannie Bistro', 'Small Chops', 'Snail Plate', 'Snail Plate', 4300::numeric, false),
      ('Bannie Bistro', 'Platters', 'Small', 'Platters - Small', 8650::numeric, false),
      ('Bannie Bistro', 'Platters', 'Small with Snail', 'Platters - Small with Snail', 18300::numeric, false),
      ('Bannie Bistro', 'Platters', 'Small with Corn Dog', 'Platters - Small with Corn Dog', 15050::numeric, false),
      ('Bannie Bistro', 'Platters', 'Small with Shrimps & Crab', 'Platters - Small with Shrimps & Crab', 23650::numeric, false),
      ('Bannie Bistro', 'Platters', 'Governor''s', 'Platters - Governor''s', 20450::numeric, false),
      ('Bannie Bistro', 'Platters', 'Governor''s with Snail', 'Platters - Governor''s with Snail', 30100::numeric, false),
      ('Bannie Bistro', 'Platters', 'Governor''s with Corn Dog', 'Platters - Governor''s with Corn Dog', 26900::numeric, false),
      ('Bannie Bistro', 'Platters', 'Governor''s with Shrimps & Crab', 'Platters - Governor''s with Shrimps & Crab', 32250::numeric, false),
      ('Bannie Bistro', 'Platters', 'Minister''s', 'Platters - Minister''s', 32250::numeric, false),
      ('Bannie Bistro', 'Platters', 'Minister''s with Snail', 'Platters - Minister''s with Snail', 41150::numeric, false),
      ('Bannie Bistro', 'Platters', 'Minister''s with Corn Dog', 'Platters - Minister''s with Corn Dog', 39800::numeric, false),
      ('Bannie Bistro', 'Platters', 'Minister''s with Shrimps & Crab', 'Platters - Minister''s with Shrimps & Crab', 46250::numeric, false),
      ('Bannie Bistro', 'Platters', 'President''s', 'Platters - President''s', 60200::numeric, false),
      ('Bannie Bistro', 'Platters', 'President''s with Snail', 'Platters - President''s with Snail', 69900::numeric, false),
      ('Bannie Bistro', 'Platters', 'President''s with Corn Dog', 'Platters - President''s with Corn Dog', 67750::numeric, false),
      ('Bannie Bistro', 'Platters', 'President''s with Shrimps & Crab', 'Platters - President''s with Shrimps & Crab', 78500::numeric, false),
      ('Dough House', 'Main Dish', 'Asun Basmati Rice (scoop)', 'Asun Basmati Rice (scoop)', 2000::numeric, false),
      ('Dough House', 'Main Dish', 'Special Jollof Rice (scoop)', 'Special Jollof Rice (scoop)', 900::numeric, false),
      ('Dough House', 'Main Dish', 'Fried Rice (scoop)', 'Fried Rice (scoop)', 900::numeric, false),
      ('Dough House', 'Main Dish', 'White Rice (scoop)', 'White Rice (scoop)', 500::numeric, false),
      ('Dough House', 'Main Dish', 'Ofada Rice (scoop)', 'Ofada Rice (scoop)', 1000::numeric, false),
      ('Dough House', 'Main Dish', 'Coconut Rice (scoop)', 'Coconut Rice (scoop)', 1200::numeric, false),
      ('Dough House', 'Main Dish', 'Jambalaya Rice (scoop)', 'Jambalaya Rice (scoop)', 2000::numeric, false),
      ('Dough House', 'Main Dish', 'Stir Fry Pasta', 'Stir Fry Pasta', 4500::numeric, false),
      ('Dough House', 'Main Dish', 'Poundo', 'Poundo', 1000::numeric, false),
      ('Dough House', 'Main Dish', 'Semo', 'Semo', 1000::numeric, false),
      ('Dough House', 'Main Dish', 'Eba', 'Eba', 500::numeric, false),
      ('Dough House', 'Main Dish', 'Egusi', 'Egusi', 1000::numeric, false),
      ('Dough House', 'Main Dish', 'Efo Riro', 'Efo Riro', 1000::numeric, false),
      ('Dough House', 'Main Dish', 'Porridge', 'Main Dish - Porridge', 1000::numeric, true),
      ('Dough House', 'Sauce', 'Ofada Sauce', 'Ofada Sauce', 1600::numeric, false),
      ('Dough House', 'Sauce', 'Buka Sauce', 'Buka Sauce', 1600::numeric, false),
      ('Dough House', 'Sauce', 'Scrambled Egg Sauce', 'Scrambled Egg Sauce', 1500::numeric, false),
      ('Dough House', 'Breakfast', 'Waffles', 'Waffles', 2500::numeric, false),
      ('Dough House', 'Breakfast', 'Pancake', 'Pancake', 3000::numeric, false),
      ('Dough House', 'Breakfast', 'Toast', 'Toast', 1500::numeric, false),
      ('Dough House', 'Breakfast', 'Coffee', 'Coffee', 1500::numeric, false),
      ('Dough House', 'Breakfast', 'Bread & Scrambled Eggs', 'Bread & Scrambled Eggs', 3500::numeric, false),
      ('Dough House', 'Breakfast', 'Breakfast Pack', 'Breakfast Pack', 4000::numeric, false),
      ('Dough House', 'Breakfast', 'Yam & Egg Sauce', 'Yam & Egg Sauce', 2500::numeric, false),
      ('Dough House', 'Breakfast', 'Akara & Pap', 'Akara & Pap', 1000::numeric, false),
      ('Dough House', 'Breakfast', 'Moi Moi & Custard', 'Moi Moi & Custard', 2500::numeric, false),
      ('Dough House', 'Breakfast', 'Boiled Plantain & Fish Sauce', 'Boiled Plantain & Fish Sauce', 4000::numeric, false),
      ('Dough House', 'Breakfast', 'Omelette, Bread with Tea/Coffee', 'Omelette, Bread with Tea/Coffee', 4500::numeric, false),
      ('Dough House', 'Breakfast', 'Mai Shayi Sandwich', 'Mai Shayi Sandwich', 4000::numeric, false),
      ('Dough House', 'Breakfast', 'Tea or Coffee', 'Tea or Coffee', 1500::numeric, false),
      ('Dough House', 'Sides', 'Beef', 'Sides - Beef', 1500::numeric, false),
      ('Dough House', 'Sides', 'Big Chicken', 'Sides - Big Chicken', 6000::numeric, false),
      ('Dough House', 'Sides', 'Mini Chicken', 'Sides - Mini Chicken', 4500::numeric, false),
      ('Dough House', 'Sides', 'Titus Fish', 'Sides - Titus Fish', 3500::numeric, false),
      ('Dough House', 'Sides', 'Hake Fish', 'Sides - Hake Fish', 3500::numeric, false),
      ('Dough House', 'Sides', 'Turkey', 'Sides - Turkey', 8000::numeric, false),
      ('Dough House', 'Sides', 'Plantains', 'Sides - Plantains', 500::numeric, false),
      ('Dough House', 'Sides', 'Coleslaw', 'Sides - Coleslaw', 500::numeric, false),
      ('Dough House', 'Sides', 'Moi Moi', 'Sides - Moi Moi', 1000::numeric, false),
      ('Dough House', 'Burgers', 'Beef Burger', 'Beef Burger', 5000::numeric, false),
      ('Dough House', 'Burgers', 'Beef Burger with Cheese', 'Beef Burger with Cheese', 5500::numeric, false),
      ('Dough House', 'Burgers', 'Chicken Burger', 'Chicken Burger', 4500::numeric, false),
      ('Dough House', 'Burgers', 'Chicken Burger with Cheese', 'Chicken Burger with Cheese', 5000::numeric, false),
      ('Dough House', 'Burgers', 'Double Decker', 'Double Decker', 7500::numeric, false),
      ('Dough House', 'Shawarma', 'Shawarma (Single/Double/Mixed Sausage)', 'Shawarma - Single/Double/Mixed Sausage', 4000::numeric, true),
      ('Dough House', 'Shawarma', 'Premium Shawarma', 'Premium Shawarma', 6000::numeric, false),
      ('Dough House', 'Finger Foods', 'Big Small Chops Platter', 'Big Small Chops Platter', 20000::numeric, false),
      ('Dough House', 'Finger Foods', 'Medium Small Chops Platter', 'Medium Small Chops Platter', 10000::numeric, false),
      ('Dough House', 'Finger Foods', 'Mini Small Chops', 'Mini Small Chops', 4000::numeric, false),
      ('Dough House', 'Finger Foods', 'Chicken Poppers', 'Chicken Poppers', 6500::numeric, false),
      ('Dough House', 'Pepper Soup', 'Goat Meat', 'Goat Meat', 6000::numeric, false),
      ('Dough House', 'Pepper Soup', 'Catfish', 'Catfish', 12000::numeric, false),
      ('Dough House', 'Drinks', 'Roselle Drink', 'Roselle Drink', 2000::numeric, false),
      ('Dough House', 'Drinks', 'Milky Yogurt', 'Milky Yogurt', 3000::numeric, false),
      ('Dough House', 'Grills', 'Croaker/Catfish Regular', 'Croaker/Catfish Regular', 12000::numeric, false),
      ('Dough House', 'Grills', 'Croaker/Catfish XL', 'Croaker/Catfish XL', 15000::numeric, false),
      ('Dough House', 'Grills', 'Croaker/Catfish XXL', 'Croaker/Catfish XXL', 18000::numeric, false),
      ('Dough House', 'Grills', 'Grilled Chicken', 'Grilled Chicken', 5500::numeric, false),
      ('Dough House', 'Grills', 'Chicken & Chips', 'Chicken & Chips', 7500::numeric, false),
      ('Dough House', 'Grills', 'Beef Suya Stick', 'Beef Suya Stick', 1500::numeric, false),
      ('Dough House', 'Grills', 'Chicken Suya', 'Chicken Suya', 7000::numeric, false),
      ('Dough House', 'Grills', 'Boli', 'Boli', 1000::numeric, false),
      ('Dough House', 'Grills', 'Portion of Chips', 'Portion of Chips', 500::numeric, false),
      ('Dough House', 'Grills', 'Asun', 'Asun', 6000::numeric, false),
      ('Dough House', 'Grills', 'Gizzard Kebab', 'Gizzard Kebab', 1500::numeric, false),
      ('Dough House', 'Grills', 'Gizz-dodo', 'Gizz-dodo', 3000::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Plain/Jam Filled', 'Plain/Jam Filled', 700::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Glazed Donut', 'Glazed Donut', 1500::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Coco Choco', 'Coco Choco', 3000::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Chocolate Filled', 'Chocolate Filled', 1200::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Cream Filled', 'Cream Filled', 1200::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Egg Roll', 'Egg Roll', 1200::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Meat Pie', 'Meat Pie', 1200::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Croissant', 'Croissant', 3000::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Sausage Bread', 'Sausage Bread', 1000::numeric, false),
      ('Dough House', 'Donuts & Pastries', 'Sausage Roll', 'Sausage Roll', 700::numeric, false),
      ('Dough House', 'Bread', 'Nutella Bread', 'Nutella Bread', 12000::numeric, false),
      ('Dough House', 'Bread', 'Hot Cross Buns', 'Hot Cross Buns', 1000::numeric, false),
      ('Dough House', 'Bread', 'DH Enriched Bread Big', 'DH Enriched Bread Big', 2400::numeric, false),
      ('Dough House', 'Bread', 'DH Enriched Bread Small', 'DH Enriched Bread Small', 1300::numeric, false),
      ('Dough House', 'Bread', 'DH Classic Bread', 'DH Classic Bread', 1600::numeric, false),
      ('Dough House', 'Bread', 'Sardine Bread', 'Sardine Bread', 3000::numeric, false),
      ('Dough House', 'Bread', 'Wheat Bread', 'Wheat Bread', 3500::numeric, false),
      ('Dough House', 'Pizza', 'Beef Pizza', 'Beef Pizza', 12000::numeric, false),
      ('Dough House', 'Pizza', 'Chicken Pizza', 'Chicken Pizza', 12000::numeric, false),
      ('Dough House', 'Pizza', 'Pepperoni Pizza', 'Pepperoni Pizza', 12000::numeric, false),
      ('Dough House', 'Pizza', 'Extra Cheese', 'Extra Cheese', 2000::numeric, false),
      ('Dough House', 'Pizza', 'Extra Protein', 'Extra Protein', 1000::numeric, false),
      ('Dough House', 'Pizza', 'Premium Pizza', 'Premium Pizza', 12000::numeric, false),
      ('Dough House', 'Pizza', 'Premium Large Pizza', 'Premium Large Pizza', 15000::numeric, false),
      ('Dough House', 'Others', 'Ewa Agoyin', 'Ewa Agoyin', 1000::numeric, false),
      ('Dough House', 'Others', 'Porridge (scoop)', 'Porridge (scoop)', 1500::numeric, false),
      ('Dough House', 'Mocktails', 'Mojito', 'Mojito', 4000::numeric, false),
      ('Dough House', 'Mocktails', 'Chapman', 'Chapman', 3000::numeric, false),
      ('Dough House', 'Mocktails', 'Blue Lagoon', 'Blue Lagoon', 4500::numeric, false),
      ('Dough House', 'Mocktails', 'Peaceful Haven', 'Peaceful Haven', 4500::numeric, false),
      ('Dough House', 'Mocktails', 'Mint Jade', 'Mint Jade', 4500::numeric, false),
      ('Dough House', 'Mocktails', 'Tangy Sunset', 'Tangy Sunset', 3500::numeric, false),
      ('Dough House', 'Food Bowls', 'Jollof Rice & 4 Beef 2.4L', 'Jollof Rice & 4 Beef 2.4L', 15000::numeric, false),
      ('Dough House', 'Food Bowls', 'Jollof Rice & 8 Beef 4L', 'Jollof Rice & 8 Beef 4L', 25000::numeric, false),
      ('Dough House', 'Food Bowls', 'Jollof Rice & 12 Beef 6L', 'Jollof Rice & 12 Beef 6L', 43000::numeric, false),
      ('Dough House', 'Food Bowls', 'Fried Rice & 2 Chicken 2.4L', 'Fried Rice & 2 Chicken 2.4L', 15000::numeric, false),
      ('Dough House', 'Food Bowls', 'Fried Rice & 4 Chicken 4L', 'Fried Rice & 4 Chicken 4L', 25000::numeric, false),
      ('Dough House', 'Food Bowls', 'Fried Rice & 7 Chicken 6L', 'Fried Rice & 7 Chicken 6L', 43000::numeric, false),
      ('Dough House', 'Dessert', 'Mini Coconut Cupcake', 'Mini Coconut Cupcake', 2000::numeric, false),
      ('Dough House', 'Dessert', 'Small Crown Cake', 'Small Crown Cake', 2500::numeric, false),
      ('Dough House', 'Dessert', 'Big Crown Cake', 'Big Crown Cake', 4000::numeric, false),
      ('Dough House', 'Dessert', 'Mini Cupcake', 'Mini Cupcake', 1500::numeric, false),
      ('Dough House', 'Dessert', 'Cup Cake', 'Cup Cake', 1000::numeric, false),
      ('Dough House', 'Dessert', 'Cake Slice', 'Cake Slice', 3000::numeric, false),
      ('Dough House', 'Dessert', 'Bar Coconut Cake', 'Bar Coconut Cake', 2500::numeric, false),
      ('Dough House', 'Dessert', 'Bar Cake', 'Bar Cake', 2000::numeric, false),
      ('Dough House', 'Dessert', 'Velvet Cascade', 'Velvet Cascade', 3500::numeric, false),
      ('Dough House', 'Dessert', 'Choco Cream Supreme', 'Choco Cream Supreme', 3500::numeric, false),
      ('Dough House', 'Dessert', 'Vanilla Delight', 'Vanilla Delight', 3500::numeric, false),
      ('Dough House', 'Ice Cream', 'Soft Serve Cone', 'Soft Serve Cone', 1500::numeric, false),
      ('Dough House', 'Ice Cream', 'Soft Serve Cup', 'Soft Serve Cup', 2500::numeric, false),
      ('Dough House', 'Milkshake', 'Vanilla', 'Milkshake - Vanilla', 5000::numeric, false),
      ('Dough House', 'Milkshake', 'Strawberry', 'Milkshake - Strawberry', 5000::numeric, false),
      ('Dough House', 'Milkshake', 'Oreo', 'Milkshake - Oreo', 5000::numeric, false),
      ('Dough House', 'Milkshake', 'Chocolate', 'Milkshake - Chocolate', 5000::numeric, false),
      ('Dough House', 'Abula', 'Amala (wrap)', 'Amala (wrap)', 500::numeric, false),
      ('Dough House', 'Abula', 'Ogunfe', 'Ogunfe', 3500::numeric, false),
      ('Dough House', 'Abula', 'Bokoto', 'Bokoto', 3700::numeric, false),
      ('Dough House', 'Abula', 'Pomo', 'Pomo', 500::numeric, false)
    ) AS menu(restaurant, category, item, product_name, price_naira, unavailable)
  LOOP
    IF v_item.restaurant = 'Bannie Bistro' THEN
      v_merchant_id := v_bannie_merchant_id;
      v_store_id := v_bannie_store_id;
    ELSE
      v_merchant_id := v_dough_house_merchant_id;
      v_store_id := v_dough_house_store_id;
    END IF;

    SELECT c.id INTO v_category_id
    FROM public.categories AS c
    WHERE c.name = v_item.category;
    IF v_category_id IS NULL THEN
      RAISE EXCEPTION 'Pilot menu stopped: category % was not created.', v_item.category;
    END IF;

    UPDATE public.products AS p
    SET merchant_id = v_merchant_id,
        category_id = v_category_id,
        price_kobo = round(v_item.price_naira * 100)::integer,
        is_available = NOT v_item.unavailable,
        is_approved = true,
        is_demo = false
    WHERE p.store_id = v_store_id
      AND lower(btrim(p.name)) IN (lower(btrim(v_item.item)), lower(btrim(v_item.product_name)))
      AND (p.category_id = v_category_id OR p.category_id IS NULL);
    GET DIAGNOSTICS v_updated_rows = ROW_COUNT;

    IF v_updated_rows = 0 THEN
      INSERT INTO public.products (
        store_id, merchant_id, category_id, name, description,
        price_kobo, is_available, is_approved, is_demo
      ) VALUES (
        v_store_id, v_merchant_id, v_category_id, v_item.product_name, '',
        round(v_item.price_naira * 100)::integer, NOT v_item.unavailable, true, false
      );
    END IF;
  END LOOP;
END;
$pilot_menu$;

COMMIT;
