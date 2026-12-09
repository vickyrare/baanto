import 'package:flutter/material.dart';

import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

const priceBandUnder34 = 'under-34';
const priceBand34To60 = '34-60';
const priceBandOver60 = 'over-60';
const browseSortRelevance = 'relevance';
const browseSortNewest = 'newest';
const browseSortPriceLow = 'price-low';
const browseSortPriceHigh = 'price-high';

const conditionSortOrder = <String, int>{
  'Used': 0,
  'Good': 1,
  'Like New': 2,
  'New': 3,
};

bool matchesBrowseFilters(
  Listing listing, {
  required String queryText,
  required String category,
  required String condition,
  required String priceBand,
  required bool freePostageOnly,
}) {
  final query = queryText.toLowerCase().trim();
  final matchesQuery =
      query.isEmpty || searchableListingText(listing).contains(query);
  return matchesQuery &&
      (category.isEmpty || listing.category == category) &&
      (condition.isEmpty || listing.condition == condition) &&
      true &&
      (!freePostageOnly || listing.hasFreePostage);
}

String searchableListingText(Listing listing) => [
  listing.title,
  listing.category,
  listing.condition,
  listing.sellerName,
  listing.location,
  listing.description,
].join(' ').toLowerCase();

int listingSearchRank(Listing listing, String queryText) {
  final query = queryText.toLowerCase().trim();
  if (query.isEmpty) return 3;
  final title = listing.title.toLowerCase();
  if (title == query) return 0;
  if (title.startsWith(query)) return 1;
  if (title.contains(query)) return 2;
  return 3;
}

List<Listing> sortBrowseListings(
  Iterable<Listing> listings, {
  required String queryText,
  required String sortMode,
}) {
  final sorted = listings.toList();
  sorted.sort((left, right) {
    if (sortMode == browseSortPriceLow) {
      final priceOrder = left.price.compareTo(right.price);
      return priceOrder != 0 ? priceOrder : left.title.compareTo(right.title);
    }
    if (sortMode == browseSortPriceHigh) {
      final priceOrder = right.price.compareTo(left.price);
      return priceOrder != 0 ? priceOrder : left.title.compareTo(right.title);
    }
    if (sortMode == browseSortNewest) {
      return right.id.compareTo(left.id);
    }

    final rankOrder = listingSearchRank(
      left,
      queryText,
    ).compareTo(listingSearchRank(right, queryText));
    return rankOrder != 0 ? rankOrder : left.title.compareTo(right.title);
  });
  return sorted;
}

IconData browseSortIcon(String sortMode) {
  return switch (sortMode) {
    browseSortPriceLow => Icons.arrow_downward,
    browseSortPriceHigh => Icons.arrow_upward,
    browseSortNewest => Icons.new_releases_outlined,
    _ => Icons.manage_search_outlined,
  };
}

String browseSortLabel(String sortMode) {
  return switch (sortMode) {
    browseSortPriceLow => 'Price: low to high',
    browseSortPriceHigh => 'Price: high to low',
    browseSortNewest => 'Newest',
    _ => 'Best match',
  };
}

Map<String, int> filterCounts(Iterable<String> values) {
  final counts = <String, int>{};
  for (final rawValue in values) {
    final value = rawValue.trim();
    if (value.isEmpty) continue;
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

List<String> sortedFilterValues(Iterable<String> values) {
  final unique = values
      .map((value) => value.trim())
      .where((value) => value.isNotEmpty)
      .toSet()
      .toList();
  unique.sort((left, right) => left.compareTo(right));
  return unique;
}

List<String> sortedConditions(Iterable<String> values) {
  final conditions = sortedFilterValues(values);
  conditions.sort((left, right) {
    final leftOrder = conditionSortOrder[left] ?? 100;
    final rightOrder = conditionSortOrder[right] ?? 100;
    if (leftOrder != rightOrder) return leftOrder.compareTo(rightOrder);
    return left.compareTo(right);
  });
  return conditions;
}

List<String> topBrowseCategories(List<Listing> listings) {
  final counts = <String, int>{};
  for (final listing in listings) {
    if (listing.category.trim().isEmpty) continue;
    counts[listing.category] = (counts[listing.category] ?? 0) + 1;
  }
  final categories = counts.keys.toList()
    ..sort((left, right) {
      final countOrder = (counts[right] ?? 0).compareTo(counts[left] ?? 0);
      return countOrder != 0 ? countOrder : left.compareTo(right);
    });
  return categories.take(8).toList();
}

String browseResultSummary({
  required int visibleCount,
  required int totalCount,
  required bool hasSearchState,
}) {
  final noun = visibleCount == 1 ? 'item' : 'items';
  if (!hasSearchState) {
    return '$totalCount available ${totalCount == 1 ? 'item' : 'items'}';
  }
  return '$visibleCount matching $noun from $totalCount active';
}

class BrowseDiscoveryChips extends StatelessWidget {
  const BrowseDiscoveryChips({
    required this.recentSearches,
    required this.categories,
    required this.selectedCategory,
    required this.onSearchSelected,
    required this.onCategorySelected,
    required this.onClearRecent,
    super.key,
  });

  final List<String> recentSearches;
  final List<String> categories;
  final String selectedCategory;
  final ValueChanged<String> onSearchSelected;
  final ValueChanged<String> onCategorySelected;
  final VoidCallback onClearRecent;

  @override
  Widget build(BuildContext context) {
    if (recentSearches.isEmpty && categories.isEmpty) {
      return const SizedBox.shrink();
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (recentSearches.isNotEmpty) ...[
          Row(
            children: [
              Text('Recent', style: Theme.of(context).textTheme.labelLarge),
              const Spacer(),
              TextButton(onPressed: onClearRecent, child: const Text('Clear')),
            ],
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: recentSearches
                  .map(
                    (query) => Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ActionChip(
                        avatar: const Icon(Icons.history, size: 18),
                        label: Text(query),
                        onPressed: () => onSearchSelected(query),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          const SizedBox(height: 8),
        ],
        if (categories.isNotEmpty) ...[
          Text(
            'Browse by category',
            style: Theme.of(context).textTheme.labelLarge,
          ),
          const SizedBox(height: 6),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: categories
                  .map(
                    (category) => Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(category),
                        selected: selectedCategory == category,
                        onSelected: (_) => onCategorySelected(category),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
        ],
      ],
    );
  }
}

class BrowseFilterPanel extends StatelessWidget {
  const BrowseFilterPanel({
    required this.categories,
    required this.categoryCounts,
    required this.conditions,
    required this.conditionCounts,
    required this.selectedCategory,
    required this.selectedCondition,
    required this.onCategoryChanged,
    required this.onConditionChanged,
    super.key,
  });

  final List<String> categories;
  final Map<String, int> categoryCounts;
  final List<String> conditions;
  final Map<String, int> conditionCounts;
  final String selectedCategory;
  final String selectedCondition;
  final ValueChanged<String?> onCategoryChanged;
  final ValueChanged<String?> onConditionChanged;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            DropdownButtonFormField<String>(
              // ignore: deprecated_member_use
              value: selectedCategory.isEmpty ? null : selectedCategory,
              decoration: const InputDecoration(
                labelText: 'Category',
                border: OutlineInputBorder(),
              ),
              hint: const Text('All categories'),
              items: categories
                  .map(
                    (category) => DropdownMenuItem(
                      value: category,
                      child: Text(
                        '$category (${categoryCounts[category] ?? 0})',
                      ),
                    ),
                  )
                  .toList(),
              onChanged: onCategoryChanged,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              // ignore: deprecated_member_use
              value: selectedCondition.isEmpty ? null : selectedCondition,
              decoration: const InputDecoration(
                labelText: 'Condition',
                border: OutlineInputBorder(),
              ),
              hint: const Text('Any condition'),
              items: conditions
                  .map(
                    (condition) => DropdownMenuItem(
                      value: condition,
                      child: Text(
                        '$condition (${conditionCounts[condition] ?? 0})',
                      ),
                    ),
                  )
                  .toList(),
              onChanged: onConditionChanged,
            ),
          ],
        ),
      ),
    );
  }
}

class ListingCard extends StatelessWidget {
  const ListingCard({required this.listing, required this.onTap, super.key});

  final Listing listing;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ListingImage(url: listing.primaryThumbnailImageUrl, size: 92),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: scheme.primaryContainer.withValues(alpha: 0.72),
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        listing.condition,
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: scheme.onPrimaryContainer,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      listing.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w800,
                        height: 1.12,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${listing.category} · ${listing.location}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Expanded(
                          child: Text(
                            'Free',
                            style: theme.textTheme.titleLarge?.copyWith(
                              fontWeight: FontWeight.w900,
                              letterSpacing: 0,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 9,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: scheme.tertiaryContainer,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            'Local collection',
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: scheme.onTertiaryContainer,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class MarketplaceListingCard extends StatelessWidget {
  const MarketplaceListingCard({
    required this.listing,
    required this.onTap,
    super.key,
  });

  final Listing listing;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    const availabilityLabel = 'Free';

    return Semantics(
      button: true,
      label: '${listing.title}, free item',
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: onTap,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    ListingImage(
                      url: listing.primaryThumbnailImageUrl,
                      radius: 8,
                    ),
                    Positioned(
                      left: 8,
                      top: 8,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.92),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 4,
                          ),
                          child: Text(
                            listing.condition,
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: const Color(0xFF172033),
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              Text(
                availabilityLabel,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.titleMedium?.copyWith(
                  color: scheme.onSurface,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                listing.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodyMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                  height: 1.15,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                listing.location.isEmpty ? listing.category : listing.location,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: scheme.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
