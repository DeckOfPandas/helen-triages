# The related lists on a recipe and a drink page, worked out once per build
# instead of once per page in Liquid. Each page gets the same sorted
# `key~…~title~url` strings its layout used to build, and the layout still
# renders them: `goes_with_entries` and `related_entries` on a recipe,
# `related_ranked` on a drink. Every value is read through the page's Liquid
# drop and compared as Liquid 4 compares it (`contains`, `for`, `sort_natural`),
# so the strings are the ones the template would have made.
# scripts/related_recipes.py and scripts/related_drinks.py are the same rules,
# and tests/test_rendered_pages.py holds the pages to them. MANUAL §9.13.
module RelatedLists
  class Liquidish
    include Jekyll::Filters
  end
  FILTERS = Liquidish.new

  module_function

  def contains(left, right)
    return false unless left && right && left.respond_to?(:include?)

    right = right.to_s if left.is_a?(String)
    left.include?(right)
  end

  def each(collection)
    return collection.empty? ? [] : [collection] if collection.is_a?(String)
    return [] unless collection.respond_to?(:each)

    collection.to_a
  end

  def out(value)
    value.is_a?(Array) ? value.join : value.to_s
  end

  def lookup(object, key)
    object.respond_to?(:key?) || object.is_a?(Liquid::Drop) ? object[key] : nil
  end

  def json(value)
    FILTERS.jsonify(value)
  end

  def sorted(keys)
    keys.split(";").sort { |a, b| a.to_s.casecmp(b.to_s) }
  end

  # One recipe's strings, as the layout captured them.
  def food_facts(drop)
    {
      url: drop["url"], title: out(drop["title"]),
      link: "](../#{out(drop["slug"])}/)",
      ingredients: json(drop["ingredient_groups"]),
      elsewhere: out(drop["tagline"]) + json(drop["method"]) +
                 json(drop["method_groups"]) + json(drop["notes"]),
      tags: drop["tags"],
      my_ings: "|" + each(drop["main_ingredients"]).map { |i| "#{i.to_s.downcase}|" }.join,
      main_ingredients: each(drop["main_ingredients"]),
      stars: each(drop["star_ingredients"]).map { |g| g.to_s.downcase },
    }
  end

  def goes_with(me, others)
    keys = +""
    others.each do |other|
      next if other[:url] == me[:url]

      pairs = contains(other[:elsewhere], me[:link]) || contains(me[:elsewhere], other[:link])
      pairs = false if contains(other[:ingredients], me[:link]) ||
                       contains(me[:ingredients], other[:link])
      keys << "#{other[:title]}~#{other[:url]};" if pairs
    end
    sorted(keys)
  end

  def related_food(me, others, mood_tags, pantry)
    keys = +""
    others.each do |other|
      next if other[:url] == me[:url]

      score = moods = real = larder = 0
      each(me[:tags]).each do |tag|
        next unless contains(other[:tags], tag)

        contains(mood_tags, tag) ? moods += 1 : score += 1
      end
      other[:main_ingredients].each do |ing|
        key = ing.to_s.downcase
        next unless contains(me[:my_ings], "|#{key}|")

        score += 1
        contains(pantry, key) ? larder += 1 : real += 1
      end
      # The last group is the lead: shop order puts fish and meat after the veg.
      star = if other[:stars].include?(me[:stars].last) then 2
             elsif (me[:stars] & other[:stars]).any? then 1
             else 0
             end
      next unless score.positive? || moods.positive? || star.positive?

      keys << "#{2 - star}~#{99 - moods}~#{999 - score}~#{99 - real}~#{99 - larder}~" \
              "#{other[:title]}~#{other[:url]};"
    end
    sorted(keys)
  end

  def drink_facts(drop)
    generics = each(drop["ingredients"]).flat_map { |ing| each(lookup(ing, "generic")) }
    {
      url: drop["url"], title: out(drop["title"]), mood: drop["mood"],
      generics: generics, my_generics: generics.map { |g| "|#{out(g)}|" }.join,
    }
  end

  def related_drinks(me, others)
    keys = +""
    others.each do |other|
      next if other[:url] == me[:url]

      moods = each(me[:mood]).count { |m| contains(other[:mood], m) }
      score = other[:generics].count { |g| contains(me[:my_generics], "|#{out(g)}|") }
      next unless moods.positive? || score.positive?

      keys << "#{99 - moods}~#{99 - score}~#{other[:title]}~#{other[:url]};"
    end
    sorted(keys)
  end

  def pages_with_layout(site, layout)
    site.collections.values.flat_map(&:docs).select { |doc| doc.data["layout"] == layout }
  end
end

Jekyll::Hooks.register :site, :pre_render do |site|
  food = site.data.dig("food") || {}
  mood_tags = food.dig("taxonomy", "tags", "mood")
  pantry = food["pantry"]
  published = site.collections["food_recipes"]&.docs || []
  others = published.map { |doc| RelatedLists.food_facts(doc.to_liquid) }
  RelatedLists.pages_with_layout(site, "recipe").each do |doc|
    me = RelatedLists.food_facts(doc.to_liquid)
    doc.data["goes_with_entries"] = RelatedLists.goes_with(me, others)
    doc.data["related_entries"] = RelatedLists.related_food(me, others, mood_tags, pantry)
  end

  drinks = (site.collections["cocktail_recipes"]&.docs || [])
           .map { |doc| RelatedLists.drink_facts(doc.to_liquid) }
  RelatedLists.pages_with_layout(site, "cocktail").each do |doc|
    doc.data["related_ranked"] = RelatedLists.related_drinks(
      RelatedLists.drink_facts(doc.to_liquid), drinks
    )
  end
end
