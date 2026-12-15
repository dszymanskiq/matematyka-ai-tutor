<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_guest_cannot_access_the_account_endpoint(): void
    {
        $this->get('/api/me')->assertUnauthorized();
    }

    public function test_valid_credentials_start_a_session(): void
    {
        $user = User::factory()->create(['password' => 'example-password']);

        $this->postJson('/api/login', [
            'email' => $user->email,
            'password' => 'example-password',
        ])->assertOk();

        $this->assertAuthenticatedAs($user, 'web');
    }

    public function test_the_account_endpoint_returns_the_signed_in_user(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'web')->getJson('/api/me')->assertOk()->assertExactJson([
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'tutor_instructions' => null,
        ]);
    }

    public function test_signing_out_ends_the_session(): void
    {
        $this->actingAs(User::factory()->create(), 'web')->postJson('/api/logout')->assertNoContent();

        $this->assertGuest('web');
    }
}
