# "feed me now", a practicalities button for mains on the table in LIMIT
# minutes. ON TRIAL: this file is the whole feature, rule and button. Deleting
# it, tests/test_feed_me_now.py and its MANUAL §7 line drops it.
# Worked out at build and never written in a recipe. A main is one if prep and
# cook together, at the top of any range, come to LIMIT or less. Cooling is
# not counted. Any other wait with no length, a time that cannot be read, and
# a recipe with a `start` all keep it out.
module FeedMeNow
  TAG = "feed me now".freeze
  LIMIT = 45
  # Just over the limit, and quick in spirit: Helen's exception, by filename.
  ALSO = %w[citrus-soy-salmon-sticky-rice toad-in-the-hole].freeze

  PARTS = { "½" => 0.5, "¼" => 0.25, "¾" => 0.75, "⅓" => 1.0 / 3, "⅔" => 2.0 / 3 }.freeze
  NUMBER = /\d+(?:\.\d+)?[½¼¾⅓⅔]?|[½¼¾⅓⅔]/
  LENGTH = /(?:(?:#{NUMBER})\s*[–-]\s*)?(?:(?<h>#{NUMBER})\s*h(?:ou)?rs?\b(?:\s*(?<m>\d+)\s*min(?:ute)?s?\b)?|(?<only>#{NUMBER})\s*min(?:ute)?s?\b)/
  UNREADABLE = /QQ|estimated|overnight|\bdays?\b|\bweeks?\b|\d/i

  module_function

  def number(text)
    text[/\A[\d.]+/].to_f + PARTS.fetch(text[-1], 0)
  end

  # The minutes a prep_time or cook_time comes to, or nil if it cannot be read.
  def minutes(text)
    return nil unless text.is_a?(String)
    return 0 if text.strip == "None"

    parts = text.split(/,|\bplus\b|\bthen\b|\+/).reject { |part| part.strip.empty? }
    return nil if parts.empty?

    parts.sum do |part|
      next 0 if part =~ /\bcooling\b/i

      lengths = []
      rest = part.gsub(LENGTH) do
        found = Regexp.last_match
        lengths << (found[:only] ? number(found[:only]) : number(found[:h]) * 60 + found[:m].to_i)
        ""
      end
      return nil if lengths.empty? || rest =~ UNREADABLE

      lengths.max
    end
  end

  def quick?(data, slug)
    return false unless Array(data["tags"]).include?("main") && !data["start"]
    return true if ALSO.include?(slug)

    times = [minutes(data["prep_time"]), minutes(data["cook_time"])]
    times.none?(&:nil?) && times.sum <= LIMIT
  end
end

# Low priority, so the tag arrives after related_lists.rb has made its picks
# in the same hook: the button never changes what a recipe recommends.
if defined?(Jekyll)
  Jekyll::Hooks.register :site, :pre_render, priority: :low do |site|
    buttons = site.data.dig("food", "taxonomy", "tags", "practicalities")
    next unless buttons

    buttons.replace((buttons | [FeedMeNow::TAG]).sort)
    docs = %w[food_recipes food_drafts].flat_map { |key| site.collections[key]&.docs.to_a }
    quick = docs.select { |doc| FeedMeNow.quick?(doc.data, doc.basename_without_ext) }
    quick.each { |doc| doc.data["tags"] |= [FeedMeNow::TAG] }
    Jekyll.logger.info "Feed me now:", "#{quick.size} mains"
  end
end
