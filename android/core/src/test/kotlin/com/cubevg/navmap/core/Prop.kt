package com.cubevg.navmap.core

import kotlin.random.Random

/**
 * A tiny seeded property checker for the *RegressionTest files: no library, just kotlin.random.Random.
 *
 * Each case gets its own Random(seed + case), so a failure names the one case to replay. The run's seed is fixed so
 * runs repeat; PROP_SEED=<n> in the environment tries another one. A failure prints the seed, the case and its input.
 * Generators return a small description of the input (not, say, a 10 000-point route), so the message stays readable.
 */
object Prop {
    const val CASES = 300

    val seed: Long = System.getenv("PROP_SEED")?.toLongOrNull() ?: 20_261_216L

    fun <T> forAll(name: String, cases: Int = CASES, gen: (Random) -> T, check: (T) -> Unit) {
        require(cases >= 200) { "a property needs at least 200 cases" }
        for (case in 0 until cases) {
            val caseSeed = seed + case
            val input = gen(Random(caseSeed))
            try {
                check(input)
            } catch (e: Throwable) {
                throw AssertionError(
                    "Property \"$name\" failed: seed $seed, case $case (PROP_SEED=$caseSeed replays it as case 0)\n" +
                        "input: $input\n${e.message}",
                    e,
                )
            }
        }
    }

    fun Random.chance(p: Double): Boolean = nextDouble() < p

    fun <T> Random.pick(vararg options: T): T = options[nextInt(options.size)]

    fun Random.letters(min: Int, max: Int): String {
        val n = nextInt(min, max + 1)
        return buildString { repeat(n) { append(('a'..'z').random(this@letters).let { if (nextBoolean()) it.uppercaseChar() else it }) } }
    }

    fun Random.alnum(min: Int, max: Int): String {
        val chars = ('0'..'9') + ('a'..'z') + ('A'..'Z')
        val n = nextInt(min, max + 1)
        return buildString { repeat(n) { append(chars.random(this@alnum)) } }
    }
}
