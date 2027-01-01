# IN SEASON on the food index: which foods lead a recipe, and which of its
# main ingredients have a season. Worked out at build from SOURCE, Is It
# Rhubarb Yet?'s data, and never written in a recipe. A food leads if it is
# the first main ingredient, or a main ingredient the title names. The month
# is the reader's: assets/js/season.js. MANUAL §7.1.
module InSeason
  SOURCE = "season_draft".freeze

  module_function

  # Lower case, no accents or apostrophes, each word singular.
  def words(text)
    plain = text.to_s.unicode_normalize(:nfkd).gsub(/\p{Mn}/, "").downcase.gsub(/['‘’]/, "")
    plain.scan(/[[:alnum:]]+/).map { |word| singular(word) }
  end

  def singular(word)
    return word if word.length < 4 || word.end_with?("ss")

    word.sub(/ies\z/, "y").sub(/oes\z/, "o").sub(/s\z/, "")
  end

  def names?(title, phrase)
    !phrase.empty? && title.each_cons(phrase.size).any? { |part| part == phrase }
  end

  # food => every way a title may name it: each main ingredient that is this
  # food, its own name, and that name's last word ("sprouts").
  def title_names(source)
    found = Hash.new { |all, food| all[food] = [] }
    source["ingredients"].each { |ingredient, food| found[food] << words(ingredient) }
    source["foods"].each do |food, its|
      name = words(its["name"])
      found[food].push(name, name.last(1))
    end
    (source["allYear"] + source["alwaysAvoid"]).each { |food| found[food] << words(food).first(1) }
    found
  end

  def food(ingredient, source)
    source["ingredients"][ingredient.to_s.downcase]
  end

  def leads(data, source, names = title_names(source))
    title = words(data["title"])
    mains = Array(data["main_ingredients"]).map { |ingredient| food(ingredient, source) }
    mains.select.with_index do |its, place|
      its && (place.zero? || names[its].any? { |phrase| names?(title, phrase) })
    end.uniq
  end

  # What a row on the index is given: its leads, none at all where a fish to
  # avoid leads, and the food behind each main ingredient that has a season.
  def row(data, source, names = title_names(source))
    its = leads(data, source, names)
    its = [] if (its & source["alwaysAvoid"]).any?
    foods = Array(data["main_ingredients"]).to_h { |ingredient| [ingredient, food(ingredient, source)] }
    { "leads" => its, "foods" => foods.select { |_, name| source["foods"].key?(name) } }
  end

  # The small half, for the index's own HTML. The weeks are large, and are
  # fetched (food/season.json).
  def index_data(source)
    foods = source["foods"].transform_values { |its| its.slice("name", "colour", "months", "best") }
    { "foods" => foods, "allYear" => source["allYear"] }
  end

  def weeks(source)
    source["foods"].transform_values { |its| its["weeks"] }
  end
end

if defined?(Jekyll)
  Jekyll::Hooks.register :site, :pre_render do |site|
    food = site.data["food"]
    source = food && food[InSeason::SOURCE]
    next unless source

    names = InSeason.title_names(source)
    docs = %w[food_recipes food_magic_bag food_drafts].flat_map { |key| site.collections[key]&.docs.to_a }
    docs.each { |doc| doc.data["in_season"] = InSeason.row(doc.data, source, names) }
    food["in_season"] = InSeason.index_data(source)
    food["in_season_weeks"] = InSeason.weeks(source)
    led = docs.count { |doc| doc.data["in_season"]["leads"].any? }
    Jekyll.logger.info "In season:", "#{led} recipes with a leading food"
  end
end
