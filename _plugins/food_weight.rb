# frozen_string_literal: true

# What one whole bird or joint weighs, read off its ingredient line, for the
# recipe page's link into the timings calculator (#1599). Plain Ruby with no
# Jekyll in it, so tests/test_food_shopping.py can ask it directly.

module HelenTriages
  module FoodWeight
    # `1 (about 5–5.5 kg)`: one thing, its size in the bracket. A bare weight
    # ("1.2 kg") is not read: it scales with the portions, and a link would not.
    ONE_WEIGHED = /\A1 \((?:about )?(\d+(?:\.\d+)?)(?:[–-]\d+(?:\.\d+)?)? ?kg\)\z/

    # The LOW end of a range, as text, or nil: a cook who doesn't correct it
    # then checks the meat too early, never too late.
    def self.low_kg(groups)
      Array(groups).each do |group|
        next unless group.is_a?(Hash)
        Array(group["items"]).each do |item|
          next unless item.is_a?(Hash)
          found = item["amount"].to_s.strip[ONE_WEIGHED, 1]
          return found if found
        end
      end
      nil
    end
  end
end
