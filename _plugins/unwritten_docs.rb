# Jekyll 4 renders every document in a collection with `output: false`, then
# never writes it. A draft rendered through the recipe layout costs about a
# minute of every production build and reaches no page, so a document that
# will not be written renders without its layout. Its front matter, which is
# all any template reads of an unwritten draft, is untouched. MANUAL §10.
Jekyll::Hooks.register :site, :post_read do |site|
  site.collections.each_value do |collection|
    next if collection.write?

    collection.docs.each { |doc| doc.data["layout"] = "none" }
  end
end
