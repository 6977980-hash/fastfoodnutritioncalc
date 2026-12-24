<?php
/**
 * Homepage template.
 *
 * @package FastFoodNutritionCalculators
 */

get_header();

$brands     = ffnc_get_brands();
$live       = ffnc_get_live_brands();
$live_count = count( $live );
$item_count = ffnc_count_all_items();
$method_url = ffnc_methodology_url();
$compare_url = ffnc_compare_url();
$hub_url    = ffnc_page_url( 'calculators' ) ? ffnc_page_url( 'calculators' ) : home_url( '/calculators/' );
$reviewed   = ffnc_get_recently_reviewed();
?>

<section class="ffnc-hero ffnc-hero-tool">
	<div class="ffnc-container ffnc-hero-inner">
		<h1><?php esc_html_e( 'Fast Food Nutrition Calculators for Your Favorite Restaurant Menus', 'ffnc' ); ?></h1>
		<p class="ffnc-hero-sub">
			<?php echo esc_html( sprintf( /* translators: %d brands */ __( 'Build your order from %d U.S. fast food chains and see calories, protein, carbs, fat and sodium add up as you go.', 'ffnc' ), $live_count ) ); ?>
		</p>
	</div>
	<div class="ffnc-container">
		<?php ffnc_home_tool(); ?>
		<p class="ffnc-hero-foot">
			<?php echo esc_html( sprintf( /* translators: %s items */ __( '%s menu items and sizes. Free, independent, with the data source shown on every calculator.', 'ffnc' ), number_format_i18n( $item_count ) ) ); ?>
		</p>
		<div class="ffnc-hero-ctas">
			<a class="ffnc-btn ffnc-btn-primary" href="<?php echo esc_url( $hub_url ); ?>"><?php esc_html_e( 'All Restaurant Calculators', 'ffnc' ); ?></a>
			<a class="ffnc-btn ffnc-btn-ghost" href="#ffnc-how-it-works"><?php esc_html_e( 'How It Works', 'ffnc' ); ?></a>
		</div>
	</div>
</section>

<section class="ffnc-container ffnc-home-how" id="ffnc-how-it-works">
	<h2><?php esc_html_e( 'How the Fast Food Nutrition Calculator Works', 'ffnc' ); ?></h2>
	<ol class="ffnc-home-steps">
		<li>
			<h3><?php esc_html_e( 'Choose a restaurant', 'ffnc' ); ?></h3>
			<p><?php echo esc_html( sprintf( /* translators: %d brands */ __( 'Pick one of %d U.S. chains. One meal covers one restaurant.', 'ffnc' ), $live_count ) ); ?></p>
		</li>
		<li>
			<h3><?php esc_html_e( 'Add what you order', 'ffnc' ); ?></h3>
			<p><?php esc_html_e( 'Tap an item, search the menu, or type the whole order the way you would say it: “2 cheeseburgers and large fries”.', 'ffnc' ); ?></p>
		</li>
		<li>
			<h3><?php esc_html_e( 'Read the total and try a swap', 'ffnc' ); ?></h3>
			<p><?php esc_html_e( 'Calories and macros update with every change, and each size shows what it would add or save. Open the full calculator to add sauces, toppings and removals.', 'ffnc' ); ?></p>
		</li>
	</ol>
	<p><?php esc_html_e( 'It works as a fast food calorie counter and a macro calculator in one. Every restaurant calculator also lists its items in a plain nutrition table, so you can look up a value without building an order.', 'ffnc' ); ?></p>
</section>

<?php $ffnc_meals = ffnc_home_example_meals(); ?>
<section class="ffnc-container ffnc-home-examples">
	<h2><?php esc_html_e( 'How Many Calories Are in a Fast Food Meal?', 'ffnc' ); ?></h2>
	<?php if ( $ffnc_meals ) : $ffnc_cals = wp_list_pluck( wp_list_pluck( $ffnc_meals, 'totals' ), 'calories' ); ?>
		<p><?php echo esc_html( sprintf( /* translators: 1 lowest 2 highest 3 fries and drink calories */ __( 'These everyday orders run from %1$s to %2$s calories. Sides and drinks count for a lot of that: medium fries and a medium Coca-Cola at McDonald’s add %3$s calories to any burger.', 'ffnc' ), ffnc_fmt_num( min( $ffnc_cals ) ), ffnc_fmt_num( max( $ffnc_cals ) ), do_shortcode( '[ff_val item="mcdonalds:fries-medium"]' ) + do_shortcode( '[ff_val item="mcdonalds:coke-medium"]' ) ) ); ?></p>
		<div class="ffnc-table-scroll" tabindex="0" role="region" aria-label="<?php esc_attr_e( 'Nutrition in common fast food meals (scrollable)', 'ffnc' ); ?>">
		<table class="ffnc-nutrition-table">
			<thead><tr>
				<?php foreach ( array( __( 'Order', 'ffnc' ), __( 'Calories', 'ffnc' ), __( 'Protein', 'ffnc' ), __( 'Carbs', 'ffnc' ), __( 'Fat', 'ffnc' ), __( 'Sodium', 'ffnc' ) ) as $ffnc_h ) : ?>
					<th scope="col"><?php echo esc_html( $ffnc_h ); ?></th>
				<?php endforeach; ?>
			</tr></thead>
			<tbody>
			<?php foreach ( $ffnc_meals as $ffnc_m ) : ?>
				<tr>
					<th scope="row"><?php echo esc_html( $ffnc_m['name'] ); ?> <a class="ffnc-home-meal-brand" href="<?php echo esc_url( home_url( $ffnc_m['brand']['url'] ) ); ?>"><?php echo esc_html( sprintf( /* translators: %s brand */ __( '%s calculator', 'ffnc' ), $ffnc_m['brand']['name'] ) ); ?></a></th>
					<td><?php echo esc_html( ffnc_fmt_num( $ffnc_m['totals']['calories'] ) ); ?></td>
					<td><?php echo esc_html( ffnc_fmt_num( $ffnc_m['totals']['protein'] ) ); ?>g</td>
					<td><?php echo esc_html( ffnc_fmt_num( $ffnc_m['totals']['carbs'] ) ); ?>g</td>
					<td><?php echo esc_html( ffnc_fmt_num( $ffnc_m['totals']['fat'] ) ); ?>g</td>
					<td><?php echo esc_html( ffnc_fmt_num( $ffnc_m['totals']['sodium'] ) ); ?>mg</td>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>
		</div>
		<p class="ffnc-table-note"><?php esc_html_e( 'Standard U.S. recipes, before sauces or changes, from each restaurant’s official nutrition information.', 'ffnc' ); ?></p>
	<?php endif; ?>
	<h3><?php esc_html_e( 'Planning by a number instead?', 'ffnc' ); ?></h3>
	<?php echo ffnc_home_next_links(); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped in the function. ?>
</section>

<section class="ffnc-container ffnc-brands-section">
	<h2><?php esc_html_e( 'Supported Restaurant Brands', 'ffnc' ); ?></h2>
	<p><?php esc_html_e( 'Pick a brand below to open its calculator and full nutrition guide.', 'ffnc' ); ?></p>
	<div class="ffnc-brand-grid">
		<?php foreach ( $brands as $brand ) : ?>
			<?php if ( ! empty( $brand['live'] ) ) : ?>
				<a class="ffnc-brand-card" href="<?php echo esc_url( home_url( $brand['url'] ) ); ?>">
					<?php echo ffnc_brand_badge_html( $brand, 'md' ); ?>
					<span class="ffnc-brand-name"><?php echo esc_html( $brand['name'] ); ?></span>
					<span class="ffnc-brand-cta"><?php esc_html_e( 'Calculate →', 'ffnc' ); ?></span>
				</a>
			<?php else : ?>
				<span class="ffnc-brand-card ffnc-brand-card-soon" aria-disabled="true">
					<?php echo ffnc_brand_badge_html( $brand, 'md' ); ?>
					<span class="ffnc-brand-name"><?php echo esc_html( $brand['name'] ); ?></span>
					<span class="ffnc-brand-cta ffnc-soon-tag"><?php esc_html_e( 'Coming Soon', 'ffnc' ); ?></span>
				</span>
			<?php endif; ?>
		<?php endforeach; ?>
	</div>
	<p class="ffnc-brands-more"><a href="<?php echo esc_url( $hub_url ); ?>"><?php esc_html_e( 'View All Calculators', 'ffnc' ); ?></a></p>
</section>

<section class="ffnc-container ffnc-stats">
	<div class="ffnc-stats-grid">
		<div class="ffnc-stat"><span class="ffnc-stat-number"><?php echo esc_html( $live_count ); ?></span><span><?php esc_html_e( 'Restaurant Brands', 'ffnc' ); ?></span></div>
		<div class="ffnc-stat"><span class="ffnc-stat-number"><?php echo esc_html( number_format_i18n( $item_count ) ); ?></span><span><?php esc_html_e( 'Menu Items & Sizes', 'ffnc' ); ?></span></div>
		<div class="ffnc-stat"><span class="ffnc-stat-number">100%</span><span><?php esc_html_e( 'Free to Use', 'ffnc' ); ?></span></div>
	</div>
</section>

<section class="ffnc-container ffnc-home-method" id="ffnc-data">
	<h2><?php esc_html_e( 'How We Source Nutrition Data', 'ffnc' ); ?></h2>
	<ul class="ffnc-method-points">
		<li><strong><?php esc_html_e( 'One dataset per restaurant.', 'ffnc' ); ?></strong> <?php esc_html_e( 'The calculator, the nutrition table and the comparison tool all read the same file, so numbers always match.', 'ffnc' ); ?></li>
		<li><strong><?php esc_html_e( 'Checked against the official source.', 'ffnc' ); ?></strong> <?php esc_html_e( 'Each calculator links to the restaurant’s own U.S. nutrition information and shows whether our data has been verified against it, and when.', 'ffnc' ); ?></li>
		<li><strong><?php esc_html_e( 'U.S. menus only.', 'ffnc' ); ?></strong> <?php esc_html_e( 'Recipes differ by country, so these values should not be used for restaurants outside the United States.', 'ffnc' ); ?></li>
		<li><strong><?php esc_html_e( 'Corrections welcome.', 'ffnc' ); ?></strong> <?php esc_html_e( 'If a number looks wrong you can report it; we review every report against the official source.', 'ffnc' ); ?></li>
	</ul>
	<p><?php esc_html_e( 'This is an independent resource, not affiliated with any restaurant brand on this site, and nothing here is medical or dietary advice.', 'ffnc' ); ?></p>
	<?php if ( $reviewed ) : ?>
		<h3><?php esc_html_e( 'Recently reviewed data', 'ffnc' ); ?></h3>
		<ul class="ffnc-reviewed-list">
			<?php foreach ( array_slice( $reviewed, 0, 6, true ) as $ffnc_slug => $ffnc_meta ) : $ffnc_b = ffnc_get_brand( $ffnc_slug ); ?>
				<li><a href="<?php echo esc_url( home_url( $ffnc_b['url'] ) ); ?>"><?php echo esc_html( $ffnc_b['name'] ); ?></a> — <time datetime="<?php echo esc_attr( $ffnc_meta['last_reviewed'] ); ?>"><?php echo esc_html( ffnc_format_review_date( $ffnc_meta['last_reviewed'] ) ); ?></time></li>
			<?php endforeach; ?>
		</ul>
	<?php endif; ?>
	<p>
		<?php if ( $method_url ) : ?><a href="<?php echo esc_url( $method_url ); ?>"><?php esc_html_e( 'Read our full data methodology', 'ffnc' ); ?></a> &middot; <?php endif; ?>
		<?php if ( ffnc_page_url( 'disclaimer' ) ) : ?><a href="<?php echo esc_url( ffnc_page_url( 'disclaimer' ) ); ?>"><?php esc_html_e( 'Disclaimer', 'ffnc' ); ?></a> &middot; <?php endif; ?>
		<?php if ( ffnc_page_url( 'about' ) ) : ?><a href="<?php echo esc_url( ffnc_page_url( 'about' ) ); ?>"><?php esc_html_e( 'About this project', 'ffnc' ); ?></a><?php endif; ?>
	</p>
</section>

<?php
// Popular head-to-head pages (generated from inc/page-catalog.json); only published ones are linked.
$ffnc_popular_compares = array();
if ( function_exists( 'ffnc_generated_page_url' ) ) {
	foreach ( array( 'big-mac-vs-whopper', 'chick-fil-a-vs-popeyes-chicken-sandwich', 'chipotle-vs-qdoba-chicken', 'mcnuggets-vs-chick-fil-a-nuggets', 'kfc-vs-popeyes-chicken-sandwich', 'mcdonalds-fries-vs-burger-king-fries', 'big-mac-vs-daves-single', 'baconator-vs-bacon-king', 'mcchicken-vs-chick-fil-a-sandwich' ) as $ffnc_c ) {
		$ffnc_pair = ffnc_comparison( $ffnc_c );
		$ffnc_url  = $ffnc_pair ? ffnc_generated_page_url( 'compare:' . $ffnc_c ) : '';
		if ( $ffnc_url ) {
			$ffnc_popular_compares[ $ffnc_url ] = $ffnc_pair['title'];
		}
	}
}
?>
<?php if ( $compare_url || $ffnc_popular_compares ) : ?>
<section class="ffnc-container ffnc-home-compare">
	<h2><?php esc_html_e( 'Compare Fast Food Meals Side by Side', 'ffnc' ); ?></h2>
	<p><?php esc_html_e( 'Wondering whether a Whopper or a Big Mac has more protein, or which chicken sandwich has less sodium? Pick up to three items from any of our restaurants and compare them in one table.', 'ffnc' ); ?></p>
	<?php if ( $ffnc_popular_compares ) : ?>
		<h3><?php esc_html_e( 'Popular comparisons', 'ffnc' ); ?></h3>
		<ul class="ffnc-home-blog-list ffnc-home-compare-list">
			<?php foreach ( $ffnc_popular_compares as $ffnc_url => $ffnc_title ) : ?>
				<li><a href="<?php echo esc_url( $ffnc_url ); ?>"><?php echo esc_html( $ffnc_title ); ?></a></li>
			<?php endforeach; ?>
		</ul>
	<?php endif; ?>
	<?php if ( $compare_url ) : ?>
		<p><a class="ffnc-btn ffnc-btn-solid" href="<?php echo esc_url( $compare_url ); ?>"><?php esc_html_e( 'Open the comparison tool', 'ffnc' ); ?></a></p>
	<?php endif; ?>
</section>
<?php endif; ?>

<?php
/**
 * "From the Blog" teaser — only renders once Settings → Reading has a Posts
 * page assigned and at least one post is published, so it never links to a
 * broken/empty listing. Gives the blog its first internal link from the
 * homepage (previously zero paths existed from Home to the blog at all).
 */
$ffnc_blog_page_id = (int) get_option( 'page_for_posts' );
if ( $ffnc_blog_page_id ) {
	$ffnc_recent_posts = get_posts( array( 'numberposts' => 9, 'post_status' => 'publish' ) ); // Every guide; the grid wraps.
	if ( ! empty( $ffnc_recent_posts ) ) :
		?>
		<section class="ffnc-container ffnc-home-blog">
			<h2><?php esc_html_e( 'Nutrition Guides', 'ffnc' ); ?></h2>
			<ul class="ffnc-home-blog-list">
				<?php foreach ( $ffnc_recent_posts as $ffnc_post ) : ?>
					<li><a href="<?php echo esc_url( get_permalink( $ffnc_post ) ); ?>"><?php echo esc_html( get_the_title( $ffnc_post ) ); ?></a></li>
				<?php endforeach; ?>
			</ul>
			<p><a href="<?php echo esc_url( get_permalink( $ffnc_blog_page_id ) ); ?>"><?php esc_html_e( 'View all nutrition guides →', 'ffnc' ); ?></a></p>
		</section>
		<?php
	endif;
}
?>

<section class="ffnc-container ffnc-home-faq">
	<h2><?php esc_html_e( 'Frequently Asked Questions', 'ffnc' ); ?></h2>
	<?php
	$ffnc_faq_method = $method_url ? ' <a href="' . esc_url( $method_url ) . '">' . esc_html__( 'See our methodology.', 'ffnc' ) . '</a>' : '';
	$ffnc_needs      = get_page_by_path( 'how-many-calories-should-you-eat-in-a-day', OBJECT, 'post' );
	$ffnc_faq_needs  = $ffnc_needs && 'publish' === $ffnc_needs->post_status ? ' <a href="' . esc_url( get_permalink( $ffnc_needs ) ) . '">' . esc_html__( 'Work out your own daily calories.', 'ffnc' ) . '</a>' : '';
	echo do_shortcode( '[ff_faq]
		[ff_faq_item question="Are these fast food calorie calculators official?"]No. This is an independent, unofficial resource. We are not affiliated with, endorsed by, or sponsored by any of the restaurant brands on this site. Brand names are used only to identify which menu each calculator covers.[/ff_faq_item]
		[ff_faq_item question="Where does the nutrition data come from?"]Each restaurant has one dataset that we check against that restaurant\'s official U.S. nutrition information. Every calculator page links to the official source and shows whether the data has been verified and when. Datasets that have not been verified yet are clearly labeled, and their values should be treated as estimates.' . $ffnc_faq_method . '[/ff_faq_item]
		[ff_faq_item question="Do the values apply outside the United States?"]No. Our datasets describe U.S. menus. The same item can have a different recipe, portion size and nutrition in other countries.[/ff_faq_item]
		[ff_faq_item question="Do add-ons and sauces count toward the totals?"]Yes. A selected add-on adds every nutrient the restaurant publishes for it — calories, protein, carbohydrates, fat and sodium. If the restaurant does not publish one of those values for an add-on, the calculator does not count it as zero: it marks that total with a + and names the add-on it excludes.[/ff_faq_item]
		[ff_faq_item question="Where can I find nutrition facts before ordering fast food?"]U.S. chains with 20 or more locations must post calories on their menus and give fuller nutrition information on request, and most publish a nutrition guide on their website or app. On this site, every calculator page lists the nutrition facts of the menu items it covers in one table and lets you add up your exact order, with a link to the restaurant\'s own source.[/ff_faq_item]
		[ff_faq_item question="How do I count calories and macros for a fast food meal?"]Use the calculator at the top of this page: choose the restaurant, add each item at the size you order, and read the calories, protein, carbs, fat and sodium for the whole meal. For sauces, toppings or removals, open the full restaurant calculator from there; your order goes with you.[/ff_faq_item]
		[ff_faq_item question="Is 840 calories a lot for one meal?"]It is 42% of the 2,000 calories a day used on U.S. nutrition labels, so more than a third of that day in one meal. Whether that is a lot for you depends on your own needs and what else you eat that day.' . $ffnc_faq_needs . '[/ff_faq_item]
		[ff_faq_item question="How much does a smaller size save?"]At McDonald\'s, small fries instead of medium save ' . ffnc_home_saving( 'fries-medium', 'fries-small' ) . ' calories, and a small Coca-Cola instead of a medium saves ' . ffnc_home_saving( 'coke-medium', 'coke-small' ) . '. The calculator shows this difference beside every size before you switch.[/ff_faq_item]
		[ff_faq_item question="Is it free to use these calculators?"]Yes. Every calculator is free, with no account or sign-up.[/ff_faq_item]
	[/ff_faq]' );
	// The FAQ shortcode above runs outside the normal the_content pipeline
	// (this template builds the page by hand, not via the Loop), so the
	// FAQPage JSON-LD that ffnc_append_page_extras() would normally attach
	// via the_content never fires here. Emit it directly instead, keyed to
	// the front page's own id, right after the shortcode has populated the
	// FAQ collector — see ffnc_get_faq_schema_script() in inc/template-tags.php.
	echo ffnc_get_faq_schema_script( get_queried_object_id() );
	?>
</section>

<?php get_footer(); ?>
