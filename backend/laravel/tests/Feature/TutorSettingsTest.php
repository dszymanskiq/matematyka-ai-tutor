<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TutorSettingsTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_guest_cannot_save_tutor_instructions(): void
    {
        $this->patchJson('/api/tutor-settings', [
            'tutor_instructions' => 'Give me hints.',
        ])->assertUnauthorized();
    }

    public function test_instructions_are_saved_and_cleared_for_the_signed_in_user(): void
    {
        $user = User::factory()->create();
        $otherUser = User::factory()->create();
        $instructions = 'Give me hints first.';

        $this->actingAs($user, 'web')->patchJson('/api/tutor-settings', [
            'tutor_instructions' => "  $instructions  ",
            'user_id' => $otherUser->id,
        ])->assertOk()->assertExactJson(['tutor_instructions' => $instructions]);

        $this->assertSame($instructions, $user->fresh()->tutor_instructions);
        $this->assertNull($otherUser->fresh()->tutor_instructions);
        $this->getJson('/api/me')->assertOk()->assertJsonPath('tutor_instructions', $instructions);

        $this->patchJson('/api/tutor-settings', [
            'tutor_instructions' => '   ',
        ])->assertOk()->assertExactJson(['tutor_instructions' => null]);

        $this->assertNull($user->fresh()->tutor_instructions);
    }

    public function test_instructions_must_be_text_within_the_limit(): void
    {
        $this->actingAs(User::factory()->create(), 'web');

        foreach ([['Give me hints.'], str_repeat('a', 2001), "Give\0hints."] as $invalid) {
            $this->patchJson('/api/tutor-settings', [
                'tutor_instructions' => $invalid,
            ])->assertUnprocessable()->assertJsonValidationErrors('tutor_instructions');
        }
    }
}
