import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/ecommerce_api_client.dart';
import '../app_config.dart';
import '../browse/browse_widgets.dart';
import '../listing/listing_detail.dart';
import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

const mobileBrowsePageSize = 10;

class BrowseScreen extends StatefulWidget {
  const BrowseScreen({required this.api, super.key});

  static final targetListingNotifier = ValueNotifier<String>('');

  final EcommerceApiClient api;

  @override
  State<BrowseScreen> createState() => _BrowseScreenState();
}

class _BrowseScreenState extends State<BrowseScreen> {
  final searchController = TextEditingController();
  String queryText = '';
  String selectedCategory = '';
  String selectedCondition = '';
  String sortMode = browseSortRelevance;
  Listing? selectedListing;
  String pendingTargetListingId = '';
  List<String> recentSearches = const <String>[];
  int refreshNonce = 0;
  int currentPage = 0;
  List<String?> pageCursors = <String?>[null];
  Future<_BrowsePage>? pageFuture;
  String? pageFutureKey;

  @override
  void initState() {
    super.initState();
    BrowseScreen.targetListingNotifier.addListener(_handleTargetListing);
    _loadRecentSearches();
  }

  @override
  void dispose() {
    BrowseScreen.targetListingNotifier.removeListener(_handleTargetListing);
    searchController.dispose();
    super.dispose();
  }

  void _handleTargetListing() {
    final listingId = BrowseScreen.targetListingNotifier.value;
    if (listingId.isEmpty) return;
    BrowseScreen.targetListingNotifier.value = '';
    setState(() {
      pendingTargetListingId = listingId;
      selectedListing = null;
      queryText = '';
      selectedCategory = '';
      selectedCondition = '';
      sortMode = browseSortRelevance;
      currentPage = 0;
      searchController.clear();
    });
  }

  Future<void> _refreshListings() async {
    setState(() {
      refreshNonce++;
      pageFutureKey = null;
    });
    await _browsePageFuture();
  }

  void _retryListings() => setState(() => refreshNonce++);

  String get _pageKey => [
    refreshNonce,
    currentPage,
    pageCursors.length > currentPage ? pageCursors[currentPage] ?? '' : '',
    queryText,
    selectedCategory,
    selectedCondition,
    sortMode,
  ].join('|');

  Future<_BrowsePage> _browsePageFuture() {
    final key = _pageKey;
    if (pageFuture != null && pageFutureKey == key) return pageFuture!;
    pageFutureKey = key;
    pageFuture = _loadBrowsePage();
    return pageFuture!;
  }

  Future<_BrowsePage> _loadBrowsePage() async {
    final sort = switch (sortMode) {
      browseSortNewest => 'newly-listed',
      browseSortPriceLow => 'price-low',
      browseSortPriceHigh => 'price-high',
      _ => 'best-match',
    };
    final params = <String, String>{
      'limit': '$mobileBrowsePageSize',
      'sort': sort,
      if (queryText.trim().isNotEmpty) 'q': queryText.trim(),
      if (selectedCategory.isNotEmpty) 'category': selectedCategory,
      if (selectedCondition.isNotEmpty) 'condition': selectedCondition,
      if (pageCursors.length > currentPage && pageCursors[currentPage] != null)
        'cursor': pageCursors[currentPage]!,
    };
    final path = Uri(path: '/api/browse', queryParameters: params).toString();
    try {
      final payload = await widget.api.publicGet(path);
      final rows = payload['items'];
      final listings = rows is List
          ? rows
                .whereType<Map>()
                .map(
                  (row) => Listing.fromMap(
                    stringValue(row['id'], ''),
                    Map<String, dynamic>.from(row),
                  ),
                )
                .where((listing) => listing.id.isNotEmpty)
                .toList()
          : <Listing>[];
      return _BrowsePage(
        listings: listings,
        nextCursor: stringValue(payload['nextCursor'], ''),
        hasMore: payload['hasMore'] == true,
      );
    } catch (_) {
      return _loadFirestoreBrowsePage();
    }
  }

  Future<_BrowsePage> _loadFirestoreBrowsePage() async {
    final snapshot = await FirebaseFirestore.instance
        .collection('listings')
        .where('status', isEqualTo: 'active')
        .where('moderationState', isEqualTo: 'clear')
        .limit(100)
        .get();
    final listings = sortBrowseListings(
      snapshot.docs
          .map(Listing.fromDoc)
          .where(
            (listing) => matchesBrowseFilters(
              listing,
              queryText: queryText,
              category: selectedCategory,
              condition: selectedCondition,
              priceBand: '',
              freePostageOnly: false,
            ),
          )
          .take(mobileBrowsePageSize),
      queryText: queryText,
      sortMode: sortMode,
    );
    return _BrowsePage(listings: listings, nextCursor: '', hasMore: false);
  }

  Future<void> _loadRecentSearches() async {
    final preferences = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      recentSearches =
          preferences.getStringList(AppConfig.recentSearchesPreferenceKey) ??
          const <String>[];
    });
  }

  Future<void> _saveRecentSearch(String value) async {
    final query = value.trim();
    if (query.length < 2) return;
    final next = [
      query,
      ...recentSearches.where(
        (item) => item.toLowerCase() != query.toLowerCase(),
      ),
    ].take(6).toList();
    setState(() => recentSearches = next);
    final preferences = await SharedPreferences.getInstance();
    await preferences.setStringList(
      AppConfig.recentSearchesPreferenceKey,
      next,
    );
  }

  Future<void> _clearRecentSearches() async {
    final preferences = await SharedPreferences.getInstance();
    await preferences.remove(AppConfig.recentSearchesPreferenceKey);
    if (mounted) setState(() => recentSearches = const <String>[]);
  }

  void _applySearch(String value) {
    searchController.text = value;
    setState(() {
      queryText = value;
      currentPage = 0;
    });
    _saveRecentSearch(value);
  }

  void _clearSearch() {
    searchController.clear();
    setState(() {
      queryText = '';
      currentPage = 0;
    });
  }

  void _clearAllSearchState() {
    searchController.clear();
    setState(() {
      queryText = '';
      selectedCategory = '';
      selectedCondition = '';
      sortMode = browseSortRelevance;
      currentPage = 0;
    });
  }

  bool get hasQuery => queryText.trim().isNotEmpty;

  bool get hasActiveFilters =>
      selectedCategory.isNotEmpty || selectedCondition.isNotEmpty || false;

  bool get hasSearchState =>
      hasQuery || hasActiveFilters || sortMode != browseSortRelevance;

  List<Widget> activeFilterChips() => [
    if (selectedCategory.isNotEmpty)
      InputChip(
        visualDensity: VisualDensity.compact,
        label: Text(selectedCategory),
        avatar: const Icon(Icons.category_outlined, size: 18),
        onDeleted: () => setState(() {
          selectedCategory = '';
          currentPage = 0;
        }),
      ),
    if (selectedCondition.isNotEmpty)
      InputChip(
        visualDensity: VisualDensity.compact,
        label: Text(selectedCondition),
        avatar: const Icon(Icons.verified_outlined, size: 18),
        onDeleted: () => setState(() {
          selectedCondition = '';
          currentPage = 0;
        }),
      ),
    if (sortMode != browseSortRelevance)
      InputChip(
        visualDensity: VisualDensity.compact,
        label: Text(browseSortLabel(sortMode)),
        avatar: const Icon(Icons.sort, size: 18),
        onDeleted: () => setState(() {
          sortMode = browseSortRelevance;
          currentPage = 0;
        }),
      ),
  ];

  Future<void> _openSortSheet(BuildContext context, int resultCount) async {
    final nextSort = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.sort),
              title: const Text('Sort results'),
              subtitle: Text(
                '$resultCount ${resultCount == 1 ? 'listing' : 'listings'}',
              ),
            ),
            for (final mode in const [browseSortRelevance, browseSortNewest])
              RadioListTile<String>(
                value: mode,
                // ignore: deprecated_member_use
                groupValue: sortMode,
                secondary: Icon(browseSortIcon(mode)),
                title: Text(browseSortLabel(mode)),
                // ignore: deprecated_member_use
                onChanged: (value) => Navigator.of(context).pop(value),
              ),
          ],
        ),
      ),
    );
    if (nextSort == null || nextSort == sortMode) return;
    setState(() {
      sortMode = nextSort;
      currentPage = 0;
    });
  }

  Future<void> _openFiltersSheet(
    BuildContext context, {
    required List<String> categories,
    required Map<String, int> categoryCounts,
    required List<String> conditions,
    required Map<String, int> conditionCounts,
  }) async {
    var nextCategory = selectedCategory;
    var nextCondition = selectedCondition;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => StatefulBuilder(
        builder: (context, setSheetState) => SafeArea(
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              20,
              0,
              20,
              20 + MediaQuery.viewInsetsOf(context).bottom,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Text(
                      'Filters',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    const Spacer(),
                    TextButton(
                      onPressed: () => setSheetState(() {
                        nextCategory = '';
                        nextCondition = '';
                      }),
                      child: const Text('Clear all'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                BrowseFilterPanel(
                  categories: categories,
                  categoryCounts: categoryCounts,
                  conditions: conditions,
                  conditionCounts: conditionCounts,
                  selectedCategory: nextCategory,
                  selectedCondition: nextCondition,
                  onCategoryChanged: (value) =>
                      setSheetState(() => nextCategory = value ?? ''),
                  onConditionChanged: (value) =>
                      setSheetState(() => nextCondition = value ?? ''),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () {
                    setState(() {
                      selectedCategory = nextCategory;
                      selectedCondition = nextCondition;
                      currentPage = 0;
                    });
                    Navigator.of(context).pop();
                  },
                  child: const Text('Show results'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<_BrowsePage>(
      future: _browsePageFuture(),
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return RetryEmptyState(
            icon: Icons.wifi_off_outlined,
            title: 'Listings could not load',
            message: 'Check your connection and try again.',
            onRetry: _retryListings,
          );
        }
        if (!snapshot.hasData) {
          return const LoadingSkeletonList();
        }

        final page = snapshot.data!;
        final allListings = page.listings;
        final categories = sortedFilterValues(
          allListings.map((listing) => listing.category),
        );
        final conditions = sortedConditions(
          allListings.map((listing) => listing.condition),
        );
        final listings = page.listings;
        final pageListings = page.listings;

        if (pendingTargetListingId.isNotEmpty) {
          final target = allListings
              .where((listing) => listing.id == pendingTargetListingId)
              .firstOrNull;
          if (target != null) {
            selectedListing = target;
            pendingTargetListingId = '';
          }
        }

        final selected = selectedListing;
        if (selected != null) {
          final detailListing =
              listings
                  .where((listing) => listing.id == selected.id)
                  .firstOrNull ??
              selected;
          return ListingDetailScreen(
            listing: detailListing,
            api: widget.api,
            onBack: () => setState(() => selectedListing = null),
          );
        }

        return RefreshIndicator(
          onRefresh: _refreshListings,
          child: ListView(
            padding: const EdgeInsets.all(16),
            physics: const AlwaysScrollableScrollPhysics(),
            children: [
              Text(
                'Free things nearby',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const SizedBox(height: 4),
              Text(
                'Give useful things a second life in your community.',
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 16),
              SearchBar(
                controller: searchController,
                leading: const Icon(Icons.search),
                hintText: 'Search free items nearby',
                trailing: [
                  if (hasQuery)
                    IconButton(
                      tooltip: 'Clear search',
                      onPressed: _clearSearch,
                      icon: const Icon(Icons.close),
                    ),
                ],
                onChanged: (value) => setState(() {
                  queryText = value;
                  currentPage = 0;
                }),
                onSubmitted: _applySearch,
              ),
              const SizedBox(height: 14),
              BrowseDiscoveryChips(
                recentSearches: recentSearches,
                categories: topBrowseCategories(allListings),
                selectedCategory: selectedCategory,
                onSearchSelected: _applySearch,
                onCategorySelected: (value) => setState(() {
                  selectedCategory = value;
                  currentPage = 0;
                }),
                onClearRecent: _clearRecentSearches,
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _openFiltersSheet(
                        context,
                        categories: categories,
                        categoryCounts: filterCounts(
                          allListings.map((listing) => listing.category),
                        ),
                        conditions: conditions,
                        conditionCounts: filterCounts(
                          allListings.map((listing) => listing.condition),
                        ),
                      ),
                      icon: const Icon(Icons.tune),
                      label: Text(
                        hasActiveFilters
                            ? 'Filters (${activeFilterChips().length})'
                            : 'Filters',
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _openSortSheet(context, listings.length),
                      icon: const Icon(Icons.sort),
                      label: Text(browseSortLabel(sortMode)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton(
                    tooltip: 'Clear search and filters',
                    onPressed: hasSearchState ? _clearAllSearchState : null,
                    icon: const Icon(Icons.filter_alt_off_outlined),
                  ),
                ],
              ),
              if (activeFilterChips().isNotEmpty) ...[
                const SizedBox(height: 10),
                Wrap(spacing: 8, runSpacing: 8, children: activeFilterChips()),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          hasSearchState ? 'Search results' : 'Available now',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        const SizedBox(height: 2),
                        Text(
                          browseResultSummary(
                            visibleCount: listings.length,
                            totalCount: listings.length,
                            hasSearchState: hasSearchState,
                          ),
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(
                                color: Theme.of(
                                  context,
                                ).colorScheme.onSurfaceVariant,
                              ),
                        ),
                      ],
                    ),
                  ),
                  if (hasSearchState)
                    TextButton.icon(
                      onPressed: _clearAllSearchState,
                      icon: const Icon(Icons.refresh, size: 18),
                      label: const Text('Reset'),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              if (listings.isEmpty)
                EmptyState(
                  icon: Icons.search_off_outlined,
                  title: hasSearchState
                      ? 'No matching items'
                      : 'No free items found',
                  message: hasSearchState
                      ? 'Clear your search or filters to see more items.'
                      : 'New free items will appear here.',
                )
              else
                GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: pageListings.length,
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    mainAxisSpacing: 16,
                    crossAxisSpacing: 12,
                    childAspectRatio: 0.57,
                  ),
                  itemBuilder: (context, index) {
                    final listing = pageListings[index];
                    return MarketplaceListingCard(
                      listing: listing,
                      onTap: () => setState(() => selectedListing = listing),
                    );
                  },
                ),
              if (currentPage > 0 || page.hasMore) ...[
                const SizedBox(height: 8),
                _BrowsePaginationControls(
                  currentPage: currentPage,
                  startItem: currentPage * mobileBrowsePageSize + 1,
                  endItem:
                      currentPage * mobileBrowsePageSize + pageListings.length,
                  onPrevious: currentPage == 0
                      ? null
                      : () => setState(() => currentPage--),
                  onNext: !page.hasMore
                      ? null
                      : () => setState(() {
                          pageCursors = <String?>[
                            ...pageCursors.take(currentPage + 1),
                            page.nextCursor,
                          ];
                          currentPage++;
                        }),
                ),
              ],
            ],
          ),
        );
      },
    );
  }
}

class _BrowsePage {
  const _BrowsePage({
    required this.listings,
    required this.nextCursor,
    required this.hasMore,
  });

  final List<Listing> listings;
  final String nextCursor;
  final bool hasMore;
}

class _BrowsePaginationControls extends StatelessWidget {
  const _BrowsePaginationControls({
    required this.currentPage,
    required this.startItem,
    required this.endItem,
    required this.onPrevious,
    required this.onNext,
  });

  final int currentPage;
  final int startItem;
  final int endItem;
  final VoidCallback? onPrevious;
  final VoidCallback? onNext;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Showing $startItem-$endItem',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                IconButton.outlined(
                  tooltip: 'Previous page',
                  onPressed: onPrevious,
                  icon: const Icon(Icons.chevron_left),
                ),
                Expanded(
                  child: Text(
                    'Page ${currentPage + 1}',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.labelLarge,
                  ),
                ),
                IconButton.filled(
                  tooltip: 'Next page',
                  onPressed: onNext,
                  icon: const Icon(Icons.chevron_right),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class SavedScreen extends StatefulWidget {
  const SavedScreen({required this.api, super.key});

  static final targetListingNotifier = ValueNotifier<String>('');

  final EcommerceApiClient api;

  @override
  State<SavedScreen> createState() => _SavedScreenState();
}

class _SavedScreenState extends State<SavedScreen> {
  Listing? selectedListing;
  String pendingTargetListingId = '';
  int refreshNonce = 0;

  @override
  void initState() {
    super.initState();
    SavedScreen.targetListingNotifier.addListener(_handleTargetListing);
  }

  @override
  void dispose() {
    SavedScreen.targetListingNotifier.removeListener(_handleTargetListing);
    super.dispose();
  }

  void _handleTargetListing() {
    final listingId = SavedScreen.targetListingNotifier.value;
    if (listingId.isEmpty) return;
    SavedScreen.targetListingNotifier.value = '';
    setState(() {
      pendingTargetListingId = listingId;
      selectedListing = null;
    });
  }

  Future<void> _refreshSaved(User user) async {
    try {
      await FirebaseFirestore.instance
          .collection('savedListings')
          .where('userId', isEqualTo: user.uid)
          .get();
    } finally {
      if (mounted) setState(() => refreshNonce++);
    }
  }

  void _retrySaved() => setState(() => refreshNonce++);

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) => StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        key: ValueKey('saved-listings-$refreshNonce'),
        stream: FirebaseFirestore.instance
            .collection('savedListings')
            .where('userId', isEqualTo: user.uid)
            .snapshots(),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return RetryEmptyState(
              icon: Icons.wifi_off_outlined,
              title: 'Saved products could not load',
              message: 'Check your connection and try again.',
              onRetry: _retrySaved,
            );
          }
          if (!snapshot.hasData) {
            return const LoadingSkeletonList(itemCount: 3);
          }
          final savedDocs = snapshot.data!.docs;
          if (pendingTargetListingId.isNotEmpty) {
            final savedMatch = savedDocs
                .where((doc) => doc.id == pendingTargetListingId)
                .firstOrNull;
            if (savedMatch != null) {
              pendingTargetListingId = stringValue(
                savedMatch.data()['listingId'],
                pendingTargetListingId,
              );
            }
          }
          if (savedDocs.isEmpty) {
            return RefreshableEmptyState(
              icon: Icons.favorite_border,
              title: 'No saved products yet',
              message: 'Save products from Browse and they will appear here.',
              onRefresh: () => _refreshSaved(user),
            );
          }

          return FutureBuilder<List<Listing>>(
            future: _savedListings(savedDocs),
            builder: (context, listingSnapshot) {
              if (listingSnapshot.hasError) {
                return RetryEmptyState(
                  icon: Icons.cloud_off_outlined,
                  title: 'Saved products could not load',
                  message: 'Some saved product details could not be fetched.',
                  onRetry: _retrySaved,
                );
              }
              if (!listingSnapshot.hasData) {
                return const LoadingSkeletonList(itemCount: 3);
              }
              final listings = listingSnapshot.data!
                ..sort((left, right) => left.title.compareTo(right.title));
              if (pendingTargetListingId.isNotEmpty) {
                final target = listings
                    .where((listing) => listing.id == pendingTargetListingId)
                    .firstOrNull;
                if (target != null) {
                  selectedListing = target;
                  pendingTargetListingId = '';
                }
              }

              final selected = selectedListing;
              if (selected != null) {
                final detailListing =
                    listings
                        .where((listing) => listing.id == selected.id)
                        .firstOrNull ??
                    selected;
                return ListingDetailScreen(
                  listing: detailListing,
                  api: widget.api,
                  onBack: () => setState(() => selectedListing = null),
                );
              }

              return RefreshIndicator(
                onRefresh: () => _refreshSaved(user),
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  physics: const AlwaysScrollableScrollPhysics(),
                  children: [
                    Text(
                      'Saved products',
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 8),
                    Text(
                      '${listings.length} saved ${listings.length == 1 ? 'product' : 'products'}',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 12),
                    if (listings.isEmpty)
                      const EmptyState(
                        icon: Icons.favorite_border,
                        title: 'Saved products unavailable',
                        message:
                            'These saved products may no longer be active.',
                      )
                    else
                      ...listings.map(
                        (listing) => ListingCard(
                          listing: listing,
                          onTap: () =>
                              setState(() => selectedListing = listing),
                        ),
                      ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }

  Future<List<Listing>> _savedListings(
    List<QueryDocumentSnapshot<Map<String, dynamic>>> savedDocs,
  ) async {
    final listings = <Listing>[];
    for (final savedDoc in savedDocs) {
      final listingId = savedDoc.data()['listingId'];
      if (listingId is! String || listingId.isEmpty) continue;
      final listingDoc = await FirebaseFirestore.instance
          .collection('listings')
          .doc(listingId)
          .get();
      if (!listingDoc.exists) continue;
      final listing = Listing.fromDoc(listingDoc);
      if (listing.quantity <= 0) continue;
      listings.add(listing);
    }
    return listings;
  }
}
